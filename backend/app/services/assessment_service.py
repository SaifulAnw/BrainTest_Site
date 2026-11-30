from __future__ import annotations

import secrets
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.repositories.assessment_repo import AssessmentRepository
from app.schemas.assessment import (
    AccessTokenCreate,
    AccessTokenResponse,
    AssessmentCreate,
    AssessmentListResponse,
    AssessmentResponse,
    AssessmentUpdate,
    PaginationMeta,
)


class AssessmentService:
    def __init__(self, db: AsyncSession) -> None:
        self.repo = AssessmentRepository(db)

    async def create(self, data: AssessmentCreate, admin_id: UUID) -> AssessmentResponse:
        if data.available_from and data.available_until:
            if data.available_from >= data.available_until:
                raise ValidationError("available_from must be before available_until")
        assessment = await self.repo.create({**data.model_dump(), "created_by": admin_id, "status": "draft"})
        return AssessmentResponse.model_validate(assessment)

    async def get(self, id: UUID) -> AssessmentResponse:
        assessment = await self.repo.get_by_id(id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        return AssessmentResponse.model_validate(assessment)

    async def list(
        self,
        page: int,
        per_page: int,
        status: str | None,
        search: str | None,
    ) -> AssessmentListResponse:
        items, total = await self.repo.list(page, per_page, status, search)
        return AssessmentListResponse(
            data=[AssessmentResponse.model_validate(item) for item in items],
            meta=PaginationMeta(page=page, per_page=per_page, total=total),
        )

    async def update(self, id: UUID, data: AssessmentUpdate) -> AssessmentResponse:
        assessment = await self.repo.get_by_id(id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        if assessment.status == "archived":
            raise ConflictError("Cannot update archived assessment")

        values = data.model_dump(exclude_unset=True)
        available_from = values.get("available_from", assessment.available_from)
        available_until = values.get("available_until", assessment.available_until)
        if available_from and available_until and available_from >= available_until:
            raise ValidationError("available_from must be before available_until")

        if values:
            assessment = await self.repo.update(assessment, values)
        return AssessmentResponse.model_validate(assessment)

    async def publish(self, id: UUID) -> AssessmentResponse:
        assessment = await self.repo.get_by_id_for_update(id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        if assessment.status in ("published", "archived"):
            raise ConflictError("Assessment cannot be published")
        if assessment.duration_seconds <= 0:
            raise ValidationError("duration_seconds must be greater than zero before publishing")
        if assessment.available_from and assessment.available_until:
            if assessment.available_from >= assessment.available_until:
                raise ValidationError("available_from must be before available_until")
        if assessment.available_from and assessment.available_until is None:
            raise ValidationError("available_until is required when available_from is set")

        active_question_count = await self.repo.count_active_questions(id)
        if active_question_count == 0:
            raise ValidationError("Assessment must have at least one assigned active question")
        if assessment.question_count is not None and active_question_count < assessment.question_count:
            raise ValidationError("Assessment does not have enough assigned active questions")

        assessment = await self.repo.update(assessment, {"status": "published"})
        return AssessmentResponse.model_validate(assessment)

    async def unpublish(self, id: UUID) -> AssessmentResponse:
        assessment = await self.repo.get_by_id(id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        if assessment.status != "published":
            raise ConflictError("Assessment is not published")
        if await self.repo.count_active_attempts(id) > 0:
            raise ConflictError("Assessment has active attempts")
        assessment = await self.repo.update(assessment, {"status": "draft"})
        return AssessmentResponse.model_validate(assessment)

    async def archive(self, id: UUID) -> AssessmentResponse:
        assessment = await self.repo.get_by_id(id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        if assessment.status == "archived":
            raise ConflictError("Assessment is already archived")
        if await self.repo.count_active_attempts(id) > 0:
            raise ConflictError("Assessment has active attempts")
        assessment = await self.repo.update(assessment, {"status": "archived"})
        return AssessmentResponse.model_validate(assessment)

    async def delete(self, id: UUID) -> None:
        assessment = await self.repo.get_by_id(id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        if assessment.status in ("published", "archived"):
            raise ConflictError("Published or archived assessments cannot be deleted")
        await self.repo.soft_delete(assessment)

    async def generate_token(self, assessment_id: UUID, data: AccessTokenCreate) -> AccessTokenResponse:
        await self.get(assessment_id)
        token = await self.repo.create_token(
            assessment_id,
            secrets.token_urlsafe(24),
            data.label,
            data.expires_at,
        )
        return AccessTokenResponse.model_validate(token).model_copy(update={"token": token.token})

    async def list_tokens(self, assessment_id: UUID) -> list[AccessTokenResponse]:
        await self.get(assessment_id)
        tokens = await self.repo.get_tokens(assessment_id)
        return [AccessTokenResponse.model_validate(token).model_copy(update={"token": None}) for token in tokens]

    async def toggle_token(
        self,
        assessment_id: UUID,
        token_id: UUID,
        is_active: bool,
    ) -> AccessTokenResponse:
        await self.get(assessment_id)
        token = await self.repo.get_token_by_id(token_id)
        if token is None or token.assessment_id != assessment_id:
            raise NotFoundError("Access token not found")
        token = await self.repo.update_token(token, is_active)
        response = AccessTokenResponse.model_validate(token)
        return response.model_copy(update={"token": None})

    async def delete_token(self, assessment_id: UUID, token_id: UUID) -> None:
        await self.get(assessment_id)
        token = await self.repo.get_token_by_id(token_id)
        if token is None or token.assessment_id != assessment_id:
            raise NotFoundError("Access token not found")
        await self.repo.delete_token(token)
