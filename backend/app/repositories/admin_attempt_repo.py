from datetime import datetime
from uuid import UUID

from sqlalchemy import case, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.assessment import Assessment
from app.models.attempt import AssessmentAttempt, AttemptQuestionSnapshot, AttemptResponse
from app.models.integrity import IntegrityEvent
from app.models.participant import Participant


class AdminAttemptRepository:
    SCORE_BUCKET_LABELS = ("0–20%", "21–40%", "41–60%", "61–80%", "81–100%")

    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_attempt_for_update(self, attempt_id: UUID) -> AssessmentAttempt | None:
        result = await self.db.execute(
            select(AssessmentAttempt).where(AssessmentAttempt.id == attempt_id).with_for_update()
        )
        return result.scalar_one_or_none()

    async def get_assessment(self, assessment_id: UUID) -> Assessment | None:
        result = await self.db.execute(select(Assessment).where(Assessment.id == assessment_id))
        return result.scalar_one_or_none()

    async def get_snapshot_for_question(
        self,
        attempt_id: UUID,
        question_id: UUID,
    ) -> AttemptQuestionSnapshot | None:
        result = await self.db.execute(
            select(AttemptQuestionSnapshot).where(
                AttemptQuestionSnapshot.attempt_id == attempt_id,
                AttemptQuestionSnapshot.question_id == question_id,
            )
        )
        return result.scalar_one_or_none()

    async def get_response_for_question_for_update(
        self,
        attempt_id: UUID,
        question_id: UUID,
    ) -> AttemptResponse | None:
        result = await self.db.execute(
            select(AttemptResponse)
            .where(
                AttemptResponse.attempt_id == attempt_id,
                AttemptResponse.question_id == question_id,
            )
            .with_for_update()
        )
        return result.scalar_one_or_none()

    async def expire_due_attempts(self, now: datetime) -> int:
        result = await self.db.execute(
            update(AssessmentAttempt)
            .where(
                AssessmentAttempt.status == "in_progress",
                AssessmentAttempt.deadline.is_not(None),
                AssessmentAttempt.deadline <= now,
            )
            .values(status="expired", updated_at=now)
            .execution_options(synchronize_session="fetch")
        )
        return int(result.rowcount or 0)

    @staticmethod
    def build_filters(
        status: str | None,
        assessment_id: UUID | None,
        search: str | None,
        date_from: datetime | None,
        date_to: datetime | None,
    ) -> list:
        filters = [Assessment.is_deleted.is_(False)]
        if status:
            filters.append(AssessmentAttempt.status == status)
        if assessment_id is not None:
            filters.append(AssessmentAttempt.assessment_id == assessment_id)
        if search:
            pattern = f"%{search}%"
            filters.append((Participant.full_name.ilike(pattern)) | (Participant.participant_code.ilike(pattern)))
        if date_from is not None:
            filters.append(AssessmentAttempt.created_at >= date_from)
        if date_to is not None:
            filters.append(AssessmentAttempt.created_at <= date_to)
        return filters

    async def get_summary(
        self,
        status: str | None,
        assessment_id: UUID | None,
        search: str | None,
        date_from: datetime | None,
        date_to: datetime | None,
    ):
        filters = self.build_filters(status, assessment_id, search, date_from, date_to)
        submitted = AssessmentAttempt.status == "submitted"
        completed = submitted & (AssessmentAttempt.grading_status == "complete")
        pending_grading = submitted & (AssessmentAttempt.grading_status == "pending")

        stmt = (
            select(
                func.count(AssessmentAttempt.id),
                func.count(func.distinct(AssessmentAttempt.participant_id)),
                func.coalesce(func.sum(case((AssessmentAttempt.status == "created", 1), else_=0)), 0),
                func.coalesce(func.sum(case((AssessmentAttempt.status == "in_progress", 1), else_=0)), 0),
                func.coalesce(func.sum(case((submitted, 1), else_=0)), 0),
                func.coalesce(func.sum(case((AssessmentAttempt.status == "expired", 1), else_=0)), 0),
                func.coalesce(func.sum(case((AssessmentAttempt.status == "terminated", 1), else_=0)), 0),
                func.coalesce(func.sum(case((completed, 1), else_=0)), 0),
                func.coalesce(func.sum(case((pending_grading, 1), else_=0)), 0),
                func.coalesce(func.avg(case((completed, AssessmentAttempt.percentage), else_=None)), 0.0),
                func.coalesce(func.max(case((completed, AssessmentAttempt.percentage), else_=None)), 0.0),
                func.coalesce(func.min(case((completed, AssessmentAttempt.percentage), else_=None)), 0.0),
                func.coalesce(func.sum(case((completed & AssessmentAttempt.passed.is_(True), 1), else_=0)), 0),
            )
            .select_from(AssessmentAttempt)
            .join(Assessment, Assessment.id == AssessmentAttempt.assessment_id)
            .join(Participant, Participant.id == AssessmentAttempt.participant_id)
            .where(*filters)
        )
        row = (await self.db.execute(stmt)).one()
        total_attempts = int(row[0] or 0)
        submitted_count = int(row[4] or 0)
        completed_count = int(row[7] or 0)
        passed_count = int(row[12] or 0)
        completion_rate = round((completed_count / total_attempts) * 100, 2) if total_attempts else 0.0
        pass_rate = round((passed_count / completed_count) * 100, 2) if completed_count else 0.0

        return {
            "total_attempts": total_attempts,
            "total_participants": int(row[1] or 0),
            "created_count": int(row[2] or 0),
            "in_progress_count": int(row[3] or 0),
            "submitted_count": submitted_count,
            "completed_attempts": completed_count,
            "pending_grading_count": int(row[8] or 0),
            "expired_count": int(row[5] or 0),
            "terminated_count": int(row[6] or 0),
            "completion_rate": completion_rate,
            "average_percentage": round(float(row[9] or 0.0), 2),
            "highest_percentage": round(float(row[10] or 0.0), 2),
            "lowest_percentage": round(float(row[11] or 0.0), 2),
            "pass_rate": pass_rate,
            "failure_rate": round(100.0 - pass_rate, 2) if completed_count else 0.0,
        }

    async def get_score_distribution(
        self,
        status: str | None,
        assessment_id: UUID | None,
        search: str | None,
        date_from: datetime | None,
        date_to: datetime | None,
    ) -> list[dict]:
        filters = self.build_filters(status, assessment_id, search, date_from, date_to)
        percentage = AssessmentAttempt.percentage
        score_band = case(
            (func.floor(percentage) <= 20, 0),
            (func.floor(percentage) <= 40, 1),
            (func.floor(percentage) <= 60, 2),
            (func.floor(percentage) <= 80, 3),
            else_=4,
        )
        stmt = (
            select(score_band.label("bucket"), func.count(func.distinct(AssessmentAttempt.participant_id)))
            .select_from(AssessmentAttempt)
            .join(Assessment, Assessment.id == AssessmentAttempt.assessment_id)
            .join(Participant, Participant.id == AssessmentAttempt.participant_id)
            .where(
                *filters,
                AssessmentAttempt.status == "submitted",
                AssessmentAttempt.grading_status == "complete",
                percentage.is_not(None),
                percentage >= 0,
                percentage <= 100,
            )
            .group_by(score_band)
        )
        counts = {int(bucket): int(count) for bucket, count in (await self.db.execute(stmt)).all()}
        return [
            {"label": label, "participant_count": counts.get(index, 0)}
            for index, label in enumerate(self.SCORE_BUCKET_LABELS)
        ]

    async def get_question_analysis(
        self,
        status: str | None,
        assessment_id: UUID | None,
        search: str | None,
        date_from: datetime | None,
        date_to: datetime | None,
    ) -> list[dict]:
        filters = self.build_filters(status, assessment_id, search, date_from, date_to)
        is_essay = AttemptQuestionSnapshot.question_type == "essay"
        is_completed = AssessmentAttempt.grading_status == "complete"
        is_pending = AssessmentAttempt.grading_status == "pending"
        answered = AttemptResponse.selected_option_id.is_not(None)
        correct_count = func.sum(
            case((~is_essay & is_completed & AttemptResponse.is_correct.is_(True), 1), else_=0)
        )
        incorrect_count = func.sum(
            case((~is_essay & is_completed & answered & AttemptResponse.is_correct.is_(False), 1), else_=0)
        )
        unanswered_count = func.sum(
            case(
                (
                    ~is_essay
                    & is_completed
                    & or_(AttemptResponse.id.is_(None), AttemptResponse.selected_option_id.is_(None)),
                    1,
                ),
                else_=0,
            )
        )
        attempt_count = func.count(AttemptQuestionSnapshot.id)
        completed_count = func.sum(case((is_completed, 1), else_=0))
        pending_count = func.sum(case((is_pending, 1), else_=0))
        essay_graded_count = func.sum(
            case((is_essay & is_completed & (AttemptResponse.grading_status == "graded"), 1), else_=0)
        )
        essay_score_total = func.sum(
            case(
                (is_essay & is_completed & (AttemptResponse.grading_status == "graded"), AttemptResponse.score_earned),
                else_=None,
            )
        )
        stmt = (
            select(
                AttemptQuestionSnapshot.question_id,
                AttemptQuestionSnapshot.question_text,
                AttemptQuestionSnapshot.question_type,
                attempt_count.label("attempt_count"),
                completed_count.label("completed_count"),
                pending_count.label("pending_count"),
                essay_graded_count.label("essay_graded_count"),
                essay_score_total.label("essay_score_total"),
                correct_count.label("correct_count"),
                incorrect_count.label("incorrect_count"),
                unanswered_count.label("unanswered_count"),
            )
            .select_from(AttemptQuestionSnapshot)
            .join(
                AssessmentAttempt,
                AssessmentAttempt.id == AttemptQuestionSnapshot.attempt_id,
            )
            .join(Assessment, Assessment.id == AssessmentAttempt.assessment_id)
            .join(Participant, Participant.id == AssessmentAttempt.participant_id)
            .outerjoin(
                AttemptResponse,
                (AttemptResponse.attempt_id == AttemptQuestionSnapshot.attempt_id)
                & (AttemptResponse.question_id == AttemptQuestionSnapshot.question_id),
            )
            .where(*filters, AssessmentAttempt.status == "submitted")
            .group_by(
                AttemptQuestionSnapshot.question_id,
                AttemptQuestionSnapshot.question_text,
                AttemptQuestionSnapshot.question_type,
            )
            .order_by(AttemptQuestionSnapshot.question_text, AttemptQuestionSnapshot.question_id)
        )
        rows = (await self.db.execute(stmt)).all()
        return [
            {
                "question_id": question_id,
                "question_text": question_text,
                "question_type": question_type,
                "attempt_count": int(attempt_count),
                "graded_count": int(essay_graded_count or 0) if question_type == "essay" else int(completed_count or 0),
                "pending_grading_count": int(pending_count or 0) if question_type == "essay" else 0,
                "correct_count": int(correct_count),
                "incorrect_count": int(incorrect_count),
                "unanswered_count": int(unanswered_count),
                "correct_percentage": (
                    None
                    if question_type == "essay"
                    else round((int(correct_count) / int(completed_count)) * 100, 2)
                    if completed_count
                    else 0.0
                ),
                "average_score": (
                    round(float(essay_score_total) / int(essay_graded_count), 2)
                    if question_type == "essay" and essay_graded_count
                    else None
                ),
            }
            for (
                question_id,
                question_text,
                question_type,
                attempt_count,
                completed_count,
                pending_count,
                essay_graded_count,
                essay_score_total,
                correct_count,
                incorrect_count,
                unanswered_count,
            ) in rows
        ]

    async def count_list(
        self,
        status: str | None,
        assessment_id: UUID | None,
        search: str | None,
        date_from: datetime | None,
        date_to: datetime | None,
    ) -> int:
        filters = self.build_filters(status, assessment_id, search, date_from, date_to)
        stmt = (
            select(func.count(AssessmentAttempt.id))
            .select_from(AssessmentAttempt)
            .join(Assessment, Assessment.id == AssessmentAttempt.assessment_id)
            .join(Participant, Participant.id == AssessmentAttempt.participant_id)
            .where(*filters)
        )
        return int((await self.db.execute(stmt)).scalar_one() or 0)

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
        filters = self.build_filters(status, assessment_id, search, date_from, date_to)
        stmt = (
            select(
                AssessmentAttempt,
                Assessment.title.label("assessment_title"),
                Participant.full_name.label("participant_name"),
                Participant.participant_code.label("participant_code"),
            )
            .select_from(AssessmentAttempt)
            .join(Assessment, Assessment.id == AssessmentAttempt.assessment_id)
            .join(Participant, Participant.id == AssessmentAttempt.participant_id)
            .where(*filters)
            .order_by(AssessmentAttempt.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
        return (await self.db.execute(stmt)).all()

    async def get_detail(self, attempt_id: UUID):
        stmt = (
            select(
                AssessmentAttempt,
                Assessment.title.label("assessment_title"),
                Participant.full_name.label("participant_name"),
                Participant.participant_code.label("participant_code"),
            )
            .select_from(AssessmentAttempt)
            .join(Assessment, Assessment.id == AssessmentAttempt.assessment_id)
            .join(Participant, Participant.id == AssessmentAttempt.participant_id)
            .where(
                AssessmentAttempt.id == attempt_id,
                Assessment.is_deleted.is_(False),
            )
        )
        return (await self.db.execute(stmt)).one_or_none()

    async def get_snapshots(self, attempt_id: UUID):
        stmt = (
            select(AttemptQuestionSnapshot)
            .where(AttemptQuestionSnapshot.attempt_id == attempt_id)
            .order_by(AttemptQuestionSnapshot.display_order.asc())
        )
        return (await self.db.execute(stmt)).scalars().all()

    async def get_responses(self, attempt_id: UUID):
        stmt = select(AttemptResponse).where(AttemptResponse.attempt_id == attempt_id)
        return (await self.db.execute(stmt)).scalars().all()

    async def get_integrity_events(self, attempt_id: UUID) -> list[IntegrityEvent]:
        stmt = (
            select(IntegrityEvent)
            .where(IntegrityEvent.attempt_id == attempt_id)
            .order_by(IntegrityEvent.occurred_at.asc(), IntegrityEvent.id.asc())
        )
        return list((await self.db.execute(stmt)).scalars().all())
