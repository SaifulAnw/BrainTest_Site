from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.assessment import Assessment, AssessmentAccessToken, AssessmentQuestion
from app.models.attempt import AssessmentAttempt
from app.models.question import Question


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
    ) -> tuple[list[Assessment], int]:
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
        token: str,
        label: str | None,
        expires_at,
    ) -> AssessmentAccessToken:
        obj = AssessmentAccessToken(
            assessment_id=assessment_id,
            token=token,
            label=label,
            expires_at=expires_at,
        )
        self.db.add(obj)
        await self.db.flush()
        await self.db.refresh(obj)
        return obj

    async def get_tokens(self, assessment_id: UUID) -> list[AssessmentAccessToken]:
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
