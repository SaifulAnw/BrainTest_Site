from __future__ import annotations

import builtins
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.assessment import Assessment, AssessmentAccessToken, AssessmentQuestion
from app.models.attempt import AssessmentAttempt
from app.models.question import Question, QuestionOption


class AssessmentRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create(self, data: dict) -> Assessment:
        obj = Assessment(**data)
        self.db.add(obj)
        await self.db.flush()
        await self.db.refresh(obj)
        return obj

    async def get_by_id(self, id: UUID) -> Assessment | None:
        result = await self.db.execute(select(Assessment).where(Assessment.id == id, Assessment.is_deleted.is_(False)))
        return result.scalar_one_or_none()

    async def get_by_id_for_update(self, id: UUID) -> Assessment | None:
        result = await self.db.execute(
            select(Assessment).where(Assessment.id == id, Assessment.is_deleted.is_(False)).with_for_update()
        )
        return result.scalar_one_or_none()

    async def update(self, assessment: Assessment, data: dict) -> Assessment:
        for key, value in data.items():
            setattr(assessment, key, value)
        await self.db.flush()
        await self.db.refresh(assessment)
        return assessment

    async def soft_delete(self, assessment: Assessment) -> Assessment:
        assessment.is_deleted = True
        token_result = await self.db.execute(
            select(AssessmentAccessToken).where(AssessmentAccessToken.assessment_id == assessment.id)
        )
        for token in token_result.scalars().all():
            token.is_active = False
        await self.db.flush()
        await self.db.refresh(assessment)
        return assessment

    async def list(
        self,
        page: int,
        per_page: int,
        status: str | None,
        search: str | None,
    ) -> tuple[builtins.list[Assessment], int]:
        filters = [Assessment.is_deleted.is_(False)]
        if status:
            filters.append(Assessment.status == status)
        if search:
            filters.append(Assessment.title.ilike(f"%{search}%"))

        count_query = select(func.count()).select_from(Assessment).where(*filters)
        total = await self.db.scalar(count_query)

        query = select(Assessment).where(*filters)
        query = query.order_by(Assessment.created_at.desc(), Assessment.id.desc())
        query = query.offset((page - 1) * per_page).limit(per_page)
        result = await self.db.execute(query)
        return list(result.scalars().all()), total or 0

    async def create_token(
        self,
        assessment_id: UUID,
        token_hash: str,
        label: str | None,
        expires_at,
    ) -> AssessmentAccessToken:
        obj = AssessmentAccessToken(
            assessment_id=assessment_id,
            token_hash=token_hash,
            label=label,
            expires_at=expires_at,
        )
        self.db.add(obj)
        await self.db.flush()
        await self.db.refresh(obj)
        return obj

    async def get_tokens(self, assessment_id: UUID) -> builtins.list[AssessmentAccessToken]:
        result = await self.db.execute(
            select(AssessmentAccessToken).where(AssessmentAccessToken.assessment_id == assessment_id)
        )
        return list(result.scalars().all())

    async def get_token_by_id(self, token_id: UUID) -> AssessmentAccessToken | None:
        result = await self.db.execute(select(AssessmentAccessToken).where(AssessmentAccessToken.id == token_id))
        return result.scalar_one_or_none()

    async def update_token(self, token: AssessmentAccessToken, is_active: bool) -> AssessmentAccessToken:
        token.is_active = is_active
        await self.db.flush()
        await self.db.refresh(token)
        return token

    async def delete_token(self, token: AssessmentAccessToken) -> None:
        await self.db.delete(token)
        await self.db.flush()

    async def list_assigned_questions(self, assessment_id: UUID) -> builtins.list[tuple[AssessmentQuestion, Question]]:
        result = await self.db.execute(
            select(AssessmentQuestion, Question)
            .join(Question, AssessmentQuestion.question_id == Question.id)
            .where(AssessmentQuestion.assessment_id == assessment_id)
            .order_by(AssessmentQuestion.display_order, AssessmentQuestion.id)
        )
        rows = list(result.all())
        questions = [question for _, question in rows]
        await self.load_question_options(questions)
        return [(assignment, question) for assignment, question in rows]

    async def load_question_options(self, questions: builtins.list[Question]) -> None:
        if not questions:
            return
        result = await self.db.execute(
            select(QuestionOption)
            .where(QuestionOption.question_id.in_([question.id for question in questions]))
            .order_by(QuestionOption.question_id, QuestionOption.display_order)
        )
        grouped: dict[UUID, builtins.list[QuestionOption]] = {question.id: [] for question in questions}
        for option in result.scalars().all():
            grouped.setdefault(option.question_id, []).append(option)
        for question in questions:
            question.options = grouped.get(question.id, [])

    async def get_eligible_question(self, question_id: UUID) -> Question | None:
        result = await self.db.execute(
            select(Question).where(
                Question.id == question_id,
                Question.is_active.is_(True),
                Question.is_deleted.is_(False),
            )
        )
        question = result.scalar_one_or_none()
        if question:
            await self.load_question_options([question])
        return question

    async def get_assignment(self, assessment_id: UUID, question_id: UUID) -> AssessmentQuestion | None:
        result = await self.db.execute(
            select(AssessmentQuestion).where(
                AssessmentQuestion.assessment_id == assessment_id,
                AssessmentQuestion.question_id == question_id,
            )
        )
        return result.scalar_one_or_none()

    async def add_question(self, assessment_id: UUID, question_id: UUID) -> AssessmentQuestion:
        assigned_count = await self.db.scalar(
            select(func.count(AssessmentQuestion.id)).where(AssessmentQuestion.assessment_id == assessment_id)
        )
        assignment = AssessmentQuestion(
            assessment_id=assessment_id,
            question_id=question_id,
            display_order=assigned_count or 0,
        )
        self.db.add(assignment)
        await self.db.flush()
        await self.db.refresh(assignment)
        return assignment

    async def remove_question(self, assignment: AssessmentQuestion) -> None:
        assessment_id = assignment.assessment_id
        await self.db.delete(assignment)
        await self.db.flush()
        await self.normalize_assignment_order(assessment_id)

    async def reorder_questions(self, assessment_id: UUID, question_ids: builtins.list[UUID]) -> None:
        result = await self.db.execute(
            select(AssessmentQuestion)
            .where(AssessmentQuestion.assessment_id == assessment_id)
            .order_by(AssessmentQuestion.display_order, AssessmentQuestion.id)
        )
        assignments = {assignment.question_id: assignment for assignment in result.scalars().all()}
        for index, question_id in enumerate(question_ids):
            assignments[question_id].display_order = index
        await self.db.flush()

    async def normalize_assignment_order(self, assessment_id: UUID) -> None:
        result = await self.db.execute(
            select(AssessmentQuestion)
            .where(AssessmentQuestion.assessment_id == assessment_id)
            .order_by(AssessmentQuestion.display_order, AssessmentQuestion.id)
        )
        for index, assignment in enumerate(result.scalars().all()):
            assignment.display_order = index
        await self.db.flush()

    async def count_active_attempts(self, assessment_id: UUID) -> int:
        result = await self.db.execute(
            select(func.count(AssessmentAttempt.id)).where(
                AssessmentAttempt.assessment_id == assessment_id,
                AssessmentAttempt.status == "in_progress",
            )
        )
        return result.scalar_one()

    async def count_active_questions(self, assessment_id: UUID) -> int:
        result = await self.db.execute(
            select(func.count(AssessmentQuestion.id))
            .join(Question, AssessmentQuestion.question_id == Question.id)
            .where(
                AssessmentQuestion.assessment_id == assessment_id,
                Question.is_active.is_(True),
                Question.is_deleted.is_(False),
            )
        )
        return result.scalar_one()
