from __future__ import annotations

import builtins
import secrets
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.core.security import hash_token
from app.repositories.assessment_repo import AssessmentRepository
from app.schemas.assessment import (
    AccessTokenCreate,
    AccessTokenResponse,
    AssessmentCreate,
    AssessmentListResponse,
    AssessmentQuestionListResponse,
    AssessmentQuestionReorder,
    AssessmentQuestionResponse,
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
        active_question_count = await self.repo.count_active_questions(id)
        issues = self._publish_readiness(assessment, active_question_count)
        if issues:
            raise ValidationError(issues[0])

        assessment = await self.repo.update(assessment, {"status": "published"})
        return AssessmentResponse.model_validate(assessment)

    async def unpublish(self, id: UUID) -> AssessmentResponse:
        assessment = await self.repo.get_by_id_for_update(id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        if assessment.status != "published":
            raise ConflictError("Assessment is not published")
        if await self.repo.count_active_attempts(id) > 0:
            raise ConflictError("Assessment has active attempts")
        assessment = await self.repo.update(assessment, {"status": "draft"})
        return AssessmentResponse.model_validate(assessment)

    async def archive(self, id: UUID) -> AssessmentResponse:
        assessment = await self.repo.get_by_id_for_update(id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        if assessment.status == "archived":
            raise ConflictError("Assessment is already archived")
        if await self.repo.count_active_attempts(id) > 0:
            raise ConflictError("Assessment has active attempts")
        assessment = await self.repo.update(assessment, {"status": "archived"})
        return AssessmentResponse.model_validate(assessment)

    def _publish_readiness(
        self,
        assessment,
        active_question_count: int,
        orders: builtins.list[int] | None = None,
    ) -> builtins.list[str]:
        issues: builtins.list[str] = []
        if assessment.duration_seconds <= 0:
            issues.append("Duration must be greater than zero")
        if assessment.available_from and assessment.available_until:
            if assessment.available_from >= assessment.available_until:
                issues.append("Available until must be later than available from")
        if assessment.available_from and assessment.available_until is None:
            issues.append("Available until is required when available from is set")

        if active_question_count == 0:
            issues.append("Assessment must have at least one assigned active question")
        if assessment.question_count is not None and active_question_count < assessment.question_count:
            issues.append("Assessment does not have enough assigned active questions")

        if orders is not None and orders != list(range(len(orders))):
            issues.append("Assigned question order must be contiguous")
        return issues

    async def list_assigned_questions(self, assessment_id: UUID) -> AssessmentQuestionListResponse:
        assessment = await self.repo.get_by_id(assessment_id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        rows = await self.repo.list_assigned_questions(assessment_id)
        data = [
            AssessmentQuestionResponse.model_validate({"display_order": assignment.display_order, "question": question})
            for assignment, question in rows
        ]
        active_question_count = len(
            [question for _, question in rows if question.is_active and not question.is_deleted]
        )
        orders = [assignment.display_order for assignment, _ in rows]
        issues = self._publish_readiness(assessment, active_question_count, orders)
        return AssessmentQuestionListResponse(data=data, ready=not issues, issues=issues)

    async def reorder_questions(
        self, assessment_id: UUID, data: AssessmentQuestionReorder
    ) -> AssessmentQuestionListResponse:
        assessment = await self.repo.get_by_id_for_update(assessment_id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        if assessment.status != "draft":
            raise ConflictError("Question assignments can only be changed on draft assessments")

        question_ids = data.question_ids
        if len(set(question_ids)) != len(question_ids):
            raise ValidationError("Reorder contains duplicate question IDs")

        rows = await self.repo.list_assigned_questions(assessment_id)
        assigned_ids = {question.id for _, question in rows}
        submitted_ids = set(question_ids)
        if submitted_ids != assigned_ids:
            raise ValidationError("Reorder must contain exactly every assigned question ID and no extra IDs")

        await self.repo.reorder_questions(assessment_id, question_ids)
        return await self.list_assigned_questions(assessment_id)

    async def add_question(self, assessment_id: UUID, question_id: UUID) -> AssessmentQuestionResponse:
        assessment = await self.repo.get_by_id_for_update(assessment_id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        if assessment.status != "draft":
            raise ConflictError("Question assignments can only be changed on draft assessments")

        question = await self.repo.get_eligible_question(question_id)
        if question is None:
            raise NotFoundError("Eligible question not found")
        if await self.repo.get_assignment(assessment_id, question_id) is not None:
            raise ConflictError("Question is already assigned to this assessment")

        assignment = await self.repo.add_question(assessment_id, question_id)
        return AssessmentQuestionResponse.model_validate(
            {"display_order": assignment.display_order, "question": question}
        )

    async def remove_question(self, assessment_id: UUID, question_id: UUID) -> None:
        assessment = await self.repo.get_by_id_for_update(assessment_id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        if assessment.status != "draft":
            raise ConflictError("Question assignments can only be changed on draft assessments")

        assignment = await self.repo.get_assignment(assessment_id, question_id)
        if assignment is None:
            raise NotFoundError("Question assignment not found")
        await self.repo.remove_question(assignment)

    async def delete(self, id: UUID) -> None:
        assessment = await self.repo.get_by_id(id)
        if assessment is None:
            raise NotFoundError("Assessment not found")
        if assessment.status in ("published", "archived"):
            raise ConflictError("Published or archived assessments cannot be deleted")
        await self.repo.soft_delete(assessment)

    async def generate_token(self, assessment_id: UUID, data: AccessTokenCreate) -> AccessTokenResponse:
        await self.get(assessment_id)
        raw_token = secrets.token_urlsafe(24)
        token = await self.repo.create_token(
            assessment_id,
            hash_token(raw_token),
            data.label,
            data.expires_at,
        )
        return AccessTokenResponse(
            id=token.id,
            assessment_id=token.assessment_id,
            token=raw_token,
            label=token.label,
            is_active=token.is_active,
            expires_at=token.expires_at,
            created_at=token.created_at,
        )

    async def list_tokens(self, assessment_id: UUID) -> builtins.list[AccessTokenResponse]:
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
