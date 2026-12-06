from datetime import datetime, time, timedelta, timezone
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.repositories.admin_attempt_repo import AdminAttemptRepository
from app.services.participant_service import ParticipantService
from app.schemas.admin_attempt import ManualGradeRequest


class AdminAttemptService:
    ALLOWED_STATUSES = {"all", "created", "in_progress", "submitted", "expired", "terminated"}

    def __init__(self, db: AsyncSession):
        self.repo = AdminAttemptRepository(db)

    def validate_filters(
        self,
        status: str | None,
        date_from: datetime | None,
        date_to: datetime | None,
    ) -> tuple[str | None, datetime | None, datetime | None]:
        date_from = self.normalize_datetime(date_from)
        date_to = self.normalize_datetime(date_to)
        if date_to is not None and date_to.time() == time.min:
            date_to += timedelta(days=1, microseconds=-1)
        normalized_status = status if status and status != "all" else None
        if status is not None and status not in self.ALLOWED_STATUSES:
            raise ValidationError("Invalid attempt status")
        if date_from is not None and date_to is not None and date_from > date_to:
            raise ValidationError("date_from must be before or equal to date_to")
        return normalized_status, date_from, date_to

    @staticmethod
    def normalize_datetime(value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is not None:
            return value.astimezone(timezone.utc).replace(tzinfo=None)
        return value

    @staticmethod
    def _utc_now() -> datetime:
        return datetime.now(timezone.utc).replace(tzinfo=None)

    async def list_attempts(
        self,
        page: int,
        per_page: int,
        status: str | None,
        assessment_id: UUID | None,
        search: str | None,
        date_from: datetime | None,
        date_to: datetime | None,
    ):
        status, date_from, date_to = self.validate_filters(status, date_from, date_to)
        search = search.strip() if search and search.strip() else None
        finalized_count = await ParticipantService(self.repo.db).finalize_due_attempts(self._utc_now())
        if finalized_count:
            await self.repo.db.commit()
        summary = await self.repo.get_summary(status, assessment_id, search, date_from, date_to)
        score_distribution = await self.repo.get_score_distribution(status, assessment_id, search, date_from, date_to)
        question_analysis = await self.repo.get_question_analysis(status, assessment_id, search, date_from, date_to)
        total = await self.repo.count_list(status, assessment_id, search, date_from, date_to)
        rows = await self.repo.list_attempts(page, per_page, status, assessment_id, search, date_from, date_to)
        return summary, score_distribution, question_analysis, total, rows

    async def get_detail(self, attempt_id: UUID):
        return await self.repo.get_detail(attempt_id)

    async def grade_question(
        self,
        attempt_id: UUID,
        question_id: UUID,
        payload: ManualGradeRequest,
        admin_id: UUID,
    ) -> None:
        attempt = await self.repo.get_attempt_for_update(attempt_id)
        if attempt is None:
            raise NotFoundError("Attempt not found")
        if attempt.status != "submitted":
            raise ConflictError("Only submitted attempts can be graded")

        snapshot = await self.repo.get_snapshot_for_question(attempt_id, question_id)
        if snapshot is None:
            raise NotFoundError("Question is not part of this attempt")
        if snapshot.question_type != "essay":
            raise ValidationError("Only essay responses can be graded manually")
        if payload.score > snapshot.points:
            raise ValidationError("Score cannot exceed the question's maximum points")

        response = await self.repo.get_response_for_question_for_update(attempt_id, question_id)
        if response is None:
            raise ConflictError("Essay response is missing and cannot be graded")

        now = self._utc_now()
        response.score_earned = payload.score
        response.is_correct = None
        response.grading_status = "graded"
        response.grading_feedback = payload.feedback
        response.graded_by = admin_id
        response.graded_at = now

        snapshots = await self.repo.get_snapshots(attempt_id)
        responses = await self.repo.get_responses(attempt_id)
        response_map = {item.question_id: item for item in responses}
        essays = [item for item in snapshots if item.question_type == "essay"]
        all_essays_graded = all(
            response_map.get(item.question_id) is not None
            and (
                response_map[item.question_id].grading_status == "graded"
                or (
                    response_map[item.question_id].grading_status == "not_required"
                    and not (response_map[item.question_id].answer_text or "").strip()
                    and response_map[item.question_id].score_earned == 0
                )
            )
            for item in essays
        )

        if not all_essays_graded:
            attempt.grading_status = "pending"
            attempt.total_score = None
            attempt.percentage = None
            attempt.passed = None
            await self.repo.db.flush()
            return

        assessment = await self.repo.get_assessment(attempt.assessment_id)
        if assessment is None:
            raise NotFoundError("Assessment not found")

        total_score = 0
        max_possible_score = 0
        correct_count = 0
        incorrect_count = 0
        unanswered_count = 0
        for item in snapshots:
            max_possible_score += item.points
            item_response = response_map.get(item.question_id)
            if item.question_type == "essay":
                score_earned = item_response.score_earned if item_response else None
                total_score += score_earned if score_earned is not None else 0
                if item_response is None or not (item_response.answer_text or "").strip():
                    unanswered_count += 1
                continue

            if item_response is None or item_response.selected_option_id is None:
                unanswered_count += 1
            elif item_response.is_correct is True:
                correct_count += 1
                total_score += item_response.score_earned or 0
            else:
                incorrect_count += 1
                total_score += item_response.score_earned or 0

        attempt.grading_status = "complete"
        attempt.total_score = total_score
        attempt.max_possible_score = max_possible_score
        attempt.percentage = round((total_score / max_possible_score) * 100, 2) if max_possible_score else 0.0
        attempt.correct_count = correct_count
        attempt.incorrect_count = incorrect_count
        attempt.unanswered_count = unanswered_count
        attempt.passed = attempt.percentage >= assessment.passing_score
        await self.repo.db.flush()
