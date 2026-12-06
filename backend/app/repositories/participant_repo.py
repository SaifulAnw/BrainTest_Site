from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_token
from app.models.assessment import Assessment, AssessmentAccessToken, AssessmentQuestion
from app.models.attempt import AssessmentAttempt, AttemptQuestionSnapshot, AttemptResponse
from app.models.integrity import IntegrityEvent
from app.models.participant import Participant
from app.models.question import Question, QuestionOption


class ParticipantRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get_access_token(self, raw_token: str) -> AssessmentAccessToken | None:
        stmt = select(AssessmentAccessToken).where(AssessmentAccessToken.token_hash == hash_token(raw_token))
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_assessment_for_update(self, assessment_id: UUID) -> Assessment | None:
        stmt = select(Assessment).where(Assessment.id == assessment_id).with_for_update()
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_assessment(self, assessment_id: UUID) -> Assessment | None:
        result = await self.db.execute(select(Assessment).where(Assessment.id == assessment_id))
        return result.scalar_one_or_none()

    async def find_by_participant_code(self, participant_code: str) -> Participant | None:
        stmt = select(Participant).where(Participant.participant_code == participant_code.strip())
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def create_participant(
        self,
        full_name: str,
        email: str | None,
        participant_code: str | None,
        session_token_hash: str,
    ) -> Participant:
        participant = Participant(
            full_name=full_name.strip(),
            email=email.strip() if email else None,
            participant_code=participant_code.strip() if participant_code else None,
            session_token_hash=session_token_hash,
        )
        self.db.add(participant)
        await self.db.flush()
        return participant

    async def find_attempt_by_recovery_hash_for_update(
        self,
        assessment_id: UUID,
        recovery_token_hash: str,
    ) -> AssessmentAttempt | None:
        stmt = (
            select(AssessmentAttempt)
            .where(
                AssessmentAttempt.assessment_id == assessment_id,
                AssessmentAttempt.recovery_token_hash == recovery_token_hash,
            )
            .order_by(AssessmentAttempt.created_at.desc())
            .with_for_update()
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_in_progress_attempt_for_update(
        self,
        assessment_id: UUID,
        participant_id: UUID,
    ) -> AssessmentAttempt | None:
        stmt = (
            select(AssessmentAttempt)
            .where(
                AssessmentAttempt.assessment_id == assessment_id,
                AssessmentAttempt.participant_id == participant_id,
                AssessmentAttempt.status == "in_progress",
            )
            .order_by(AssessmentAttempt.created_at.desc())
            .with_for_update()
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def count_ended_attempts(self, assessment_id: UUID, participant_id: UUID) -> int:
        stmt = select(func.count(AssessmentAttempt.id)).where(
            AssessmentAttempt.assessment_id == assessment_id,
            AssessmentAttempt.participant_id == participant_id,
            AssessmentAttempt.status.in_(["submitted", "expired", "terminated"]),
        )
        result = await self.db.execute(stmt)
        return int(result.scalar_one() or 0)

    async def get_eligible_questions(self, assessment_id: UUID) -> list[Question]:
        stmt = (
            select(Question)
            .join(AssessmentQuestion, AssessmentQuestion.question_id == Question.id)
            .where(
                AssessmentQuestion.assessment_id == assessment_id,
                Question.is_active.is_(True),
                Question.is_deleted.is_(False),
            )
            .order_by(AssessmentQuestion.display_order.asc(), Question.id.asc())
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_options_by_question_ids(self, question_ids: list[UUID]) -> dict[UUID, list[QuestionOption]]:
        if not question_ids:
            return {}
        stmt = (
            select(QuestionOption)
            .where(QuestionOption.question_id.in_(question_ids))
            .order_by(QuestionOption.display_order.asc(), QuestionOption.id.asc())
        )
        result = await self.db.execute(stmt)
        grouped: dict[UUID, list[QuestionOption]] = {qid: [] for qid in question_ids}
        for opt in result.scalars().all():
            grouped.setdefault(opt.question_id, []).append(opt)
        return grouped

    async def create_attempt(
        self,
        assessment_id: UUID,
        participant_id: UUID,
        started_at: datetime,
        deadline: datetime,
        recovery_token_hash: str,
        recovery_token_expires_at: datetime,
    ) -> AssessmentAttempt:
        attempt = AssessmentAttempt(
            assessment_id=assessment_id,
            participant_id=participant_id,
            status="in_progress",
            started_at=started_at,
            deadline=deadline,
            recovery_token_hash=recovery_token_hash,
            recovery_token_expires_at=recovery_token_expires_at,
        )
        self.db.add(attempt)
        await self.db.flush()
        return attempt

    async def get_attempt_for_update(self, attempt_id: UUID) -> AssessmentAttempt | None:
        stmt = select(AssessmentAttempt).where(AssessmentAttempt.id == attempt_id).with_for_update()
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_due_attempts_for_update(self, now: datetime, limit: int = 100) -> list[AssessmentAttempt]:
        stmt = (
            select(AssessmentAttempt)
            .where(
                AssessmentAttempt.status.in_(["in_progress", "expired"]),
                AssessmentAttempt.submitted_at.is_(None),
                AssessmentAttempt.deadline.is_not(None),
                AssessmentAttempt.deadline <= now,
            )
            .order_by(AssessmentAttempt.deadline.asc(), AssessmentAttempt.id.asc())
            .limit(limit)
            .with_for_update(skip_locked=True)
        )
        return list((await self.db.execute(stmt)).scalars().all())

    async def get_integrity_event(self, event_id: UUID) -> IntegrityEvent | None:
        result = await self.db.execute(select(IntegrityEvent).where(IntegrityEvent.id == event_id))
        return result.scalar_one_or_none()

    async def create_integrity_event(self, event: IntegrityEvent) -> bool:
        try:
            async with self.db.begin_nested():
                self.db.add(event)
                await self.db.flush()
        except IntegrityError:
            return False
        return True

    async def list_integrity_events(self, attempt_id: UUID) -> list[IntegrityEvent]:
        stmt = (
            select(IntegrityEvent)
            .where(IntegrityEvent.attempt_id == attempt_id)
            .order_by(IntegrityEvent.occurred_at.asc(), IntegrityEvent.id.asc())
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_snapshot_for_question(self, attempt_id: UUID, question_id: UUID) -> AttemptQuestionSnapshot | None:
        stmt = select(AttemptQuestionSnapshot).where(
            AttemptQuestionSnapshot.attempt_id == attempt_id,
            AttemptQuestionSnapshot.question_id == question_id,
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_option_for_question(self, question_id: UUID, option_id: UUID) -> QuestionOption | None:
        stmt = select(QuestionOption).where(
            QuestionOption.id == option_id,
            QuestionOption.question_id == question_id,
        )
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def upsert_response(
        self,
        attempt_id: UUID,
        question_id: UUID,
        selected_option_id: UUID | None,
        answer_text: str | None,
        responded_at: datetime,
        time_spent_seconds: int = 0,
    ) -> AttemptResponse:
        added_seconds = max(0, int(time_spent_seconds or 0))
        stmt = select(AttemptResponse).where(
            AttemptResponse.attempt_id == attempt_id,
            AttemptResponse.question_id == question_id,
        )
        result = await self.db.execute(stmt)
        existing = result.scalar_one_or_none()
        if existing is not None:
            existing.selected_option_id = selected_option_id
            existing.answer_text = answer_text
            existing.responded_at = responded_at
            existing.time_spent_seconds = (existing.time_spent_seconds or 0) + added_seconds
            await self.db.flush()
            return existing

        created = AttemptResponse(
            attempt_id=attempt_id,
            question_id=question_id,
            selected_option_id=selected_option_id,
            answer_text=answer_text,
            responded_at=responded_at,
            time_spent_seconds=added_seconds,
        )
        self.db.add(created)
        await self.db.flush()
        return created

    async def list_responses_by_attempt(self, attempt_id: UUID) -> list[AttemptResponse]:
        stmt = select(AttemptResponse).where(AttemptResponse.attempt_id == attempt_id)
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def get_correct_options_by_question_ids(self, question_ids: list[UUID]) -> dict[UUID, UUID]:
        if not question_ids:
            return {}
        stmt = select(QuestionOption).where(
            QuestionOption.question_id.in_(question_ids),
            QuestionOption.is_correct.is_(True),
        )
        result = await self.db.execute(stmt)
        return {opt.question_id: opt.id for opt in result.scalars().all()}

    async def create_snapshots(self, snapshots: list[AttemptQuestionSnapshot]) -> None:
        self.db.add_all(snapshots)
        await self.db.flush()

    async def get_snapshots_by_attempt(self, attempt_id: UUID) -> list[AttemptQuestionSnapshot]:
        stmt = (
            select(AttemptQuestionSnapshot)
            .where(AttemptQuestionSnapshot.attempt_id == attempt_id)
            .order_by(AttemptQuestionSnapshot.display_order.asc(), AttemptQuestionSnapshot.id.asc())
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())
