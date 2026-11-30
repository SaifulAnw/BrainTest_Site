from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class QuestionOptionInput(BaseModel):
    id: UUID | None = None
    option_text: str = Field(min_length=1, max_length=1000)
    is_correct: bool = False


class QuestionOptionResponse(BaseModel):
    id: UUID
    question_id: UUID
    option_text: str
    is_correct: bool
    display_order: int

    model_config = ConfigDict(from_attributes=True)


class QuestionCreate(BaseModel):
    question_text: str = Field(min_length=1, max_length=5000)
    description: str | None = Field(default=None, max_length=2000)
    image_url: str | None = Field(default=None, max_length=2048)
    category_id: UUID | None = None
    difficulty: Literal["easy", "medium", "hard"] = "medium"
    points: int = Field(default=1, ge=1, le=1000)
    explanation: str | None = Field(default=None, max_length=5000)
    is_active: bool = True
    options: list[QuestionOptionInput] = Field(min_length=2, max_length=20)


class QuestionUpdate(BaseModel):
    question_text: str | None = Field(default=None, min_length=1, max_length=5000)
    description: str | None = Field(default=None, max_length=2000)
    image_url: str | None = Field(default=None, max_length=2048)
    category_id: UUID | None = None
    difficulty: Literal["easy", "medium", "hard"] | None = None
    points: int | None = Field(default=None, ge=1, le=1000)
    explanation: str | None = Field(default=None, max_length=5000)
    is_active: bool | None = None
    options: list[QuestionOptionInput] | None = Field(default=None, min_length=2, max_length=20)


class QuestionResponse(BaseModel):
    id: UUID
    question_text: str
    description: str | None
    image_url: str | None
    category_id: UUID | None
    difficulty: str
    points: int
    explanation: str | None
    is_active: bool
    is_deleted: bool
    created_at: datetime
    updated_at: datetime
    options: list[QuestionOptionResponse]

    model_config = ConfigDict(from_attributes=True)


class PaginationMeta(BaseModel):
    page: int
    per_page: int
    total: int


class QuestionListResponse(BaseModel):
    data: list[QuestionResponse]
    meta: PaginationMeta
