from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class AssessmentCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str | None = None
    instructions: str | None = None
    duration_seconds: int = Field(default=0, ge=0)
    passing_score: int = Field(default=0, ge=0)
    max_attempts: int = Field(default=1, ge=1, le=10)
    randomize_questions: bool = False
    question_count: int | None = Field(default=None, ge=1)
    require_fullscreen: bool = False
    disable_copy_paste: bool = False
    max_violations: int = Field(default=5, ge=1, le=100)
    violation_action: str = Field(default="warn", pattern=r"^(warn|flag|terminate)$")
    show_results_to_participant: bool = True
    require_email: bool = False
    require_participant_id: bool = False
    available_from: datetime | None = None
    available_until: datetime | None = None


class AssessmentUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    instructions: str | None = None
    duration_seconds: int | None = Field(default=None, ge=0)
    passing_score: int | None = Field(default=None, ge=0)
    max_attempts: int | None = Field(default=None, ge=1, le=10)
    randomize_questions: bool | None = None
    question_count: int | None = Field(default=None, ge=1)
    require_fullscreen: bool | None = None
    disable_copy_paste: bool | None = None
    max_violations: int | None = Field(default=None, ge=1, le=100)
    violation_action: str | None = Field(default=None, pattern=r"^(warn|flag|terminate)$")
    show_results_to_participant: bool | None = None
    require_email: bool | None = None
    require_participant_id: bool | None = None
    available_from: datetime | None = None
    available_until: datetime | None = None


class AssessmentResponse(BaseModel):
    id: UUID
    title: str
    description: str | None
    instructions: str | None
    duration_seconds: int
    passing_score: int
    status: str
    randomize_questions: bool
    question_count: int | None
    max_attempts: int
    require_fullscreen: bool
    disable_copy_paste: bool
    max_violations: int
    violation_action: str
    show_results_to_participant: bool
    require_email: bool
    require_participant_id: bool
    available_from: datetime | None
    available_until: datetime | None
    created_by: UUID
    is_deleted: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PaginationMeta(BaseModel):
    page: int
    per_page: int
    total: int


class AssessmentListResponse(BaseModel):
    data: list[AssessmentResponse]
    meta: PaginationMeta


class AccessTokenCreate(BaseModel):
    label: str | None = None
    expires_at: datetime | None = None


class AccessTokenResponse(BaseModel):
    id: UUID
    assessment_id: UUID
    token: str | None = None
    label: str | None
    is_active: bool
    expires_at: datetime | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
