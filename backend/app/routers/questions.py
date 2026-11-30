from __future__ import annotations

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_admin, get_db
from app.models.admin import Admin
from app.schemas.question import (
    QuestionCreate,
    QuestionListResponse,
    QuestionResponse,
    QuestionUpdate,
)
from app.services.question_service import QuestionService

router = APIRouter(prefix="/questions", tags=["questions"])


@router.get("", response_model=QuestionListResponse)
async def list_questions(
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=20, ge=1, le=100),
    search: str | None = None,
    category_id: UUID | None = None,
    difficulty: Literal["easy", "medium", "hard"] | None = None,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await QuestionService(db).list(page, per_page, search, category_id, difficulty)


@router.post("", response_model=QuestionResponse, status_code=201)
async def create_question(
    body: QuestionCreate,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await QuestionService(db).create(body)


@router.get("/{id}", response_model=QuestionResponse)
async def get_question(
    id: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await QuestionService(db).get(id)


@router.patch("/{id}", response_model=QuestionResponse)
async def update_question(
    id: UUID,
    body: QuestionUpdate,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    return await QuestionService(db).update(id, body)


@router.delete("/{id}", status_code=204)
async def delete_question(
    id: UUID,
    admin: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    await QuestionService(db).delete(id)
    return Response(status_code=204)
