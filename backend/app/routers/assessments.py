from __future__ import annotations

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_admin, get_db
from app.models.admin import Admin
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
)
from app.services.assessment_service import AssessmentService

router = APIRouter(prefix="/assessments", tags=["assessments"])


class TokenToggleRequest(BaseModel):
    is_active: bool


@router.get("", response_model=AssessmentListResponse)
async def list_assessments(
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=20, ge=1, le=100),
    status: Literal["draft", "published", "archived"] | None = None,
    search: str | None = None,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).list(page, per_page, status, search)


@router.post("", response_model=AssessmentResponse, status_code=201)
async def create_assessment(
    body: AssessmentCreate,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).create(body, admin.id)


@router.get("/{id}", response_model=AssessmentResponse)
async def get_assessment(
    id: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).get(id)


@router.patch("/{id}", response_model=AssessmentResponse)
async def update_assessment(
    id: UUID,
    body: AssessmentUpdate,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).update(id, body)


@router.get("/{id}/questions", response_model=AssessmentQuestionListResponse)
async def list_assessment_questions(
    id: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).list_assigned_questions(id)


@router.patch("/{id}/questions/reorder", response_model=AssessmentQuestionListResponse)
async def reorder_assessment_questions(
    id: UUID,
    body: AssessmentQuestionReorder,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).reorder_questions(id, body)


@router.post("/{id}/questions/{question_id}", response_model=AssessmentQuestionResponse, status_code=201)
async def add_assessment_question(
    id: UUID,
    question_id: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).add_question(id, question_id)


@router.delete("/{id}/questions/{question_id}", status_code=204)
async def remove_assessment_question(
    id: UUID,
    question_id: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    await AssessmentService(db).remove_question(id, question_id)
    return Response(status_code=204)


@router.delete("/{id}", status_code=204)
async def delete_assessment(
    id: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    await AssessmentService(db).delete(id)
    return Response(status_code=204)


@router.post("/{id}/publish", response_model=AssessmentResponse)
async def publish_assessment(
    id: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).publish(id)


@router.post("/{id}/unpublish", response_model=AssessmentResponse)
async def unpublish_assessment(
    id: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).unpublish(id)


@router.post("/{id}/archive", response_model=AssessmentResponse)
async def archive_assessment(
    id: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).archive(id)


@router.get("/{id}/tokens", response_model=list[AccessTokenResponse])
async def list_tokens(
    id: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).list_tokens(id)


@router.post("/{id}/tokens", response_model=AccessTokenResponse, status_code=201)
async def generate_token(
    id: UUID,
    body: AccessTokenCreate,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).generate_token(id, body)


@router.patch("/{id}/tokens/{tid}", response_model=AccessTokenResponse)
async def toggle_token(
    id: UUID,
    tid: UUID,
    body: TokenToggleRequest,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await AssessmentService(db).toggle_token(id, tid, body.is_active)


@router.delete("/{id}/tokens/{tid}", status_code=204)
async def delete_token(
    id: UUID,
    tid: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    await AssessmentService(db).delete_token(id, tid)
    return Response(status_code=204)
