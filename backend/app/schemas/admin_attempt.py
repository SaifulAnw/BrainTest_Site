from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class AdminAttemptSummary(BaseModel):
    total_attempts: int
    total_participants: int = 0
    created_count: int = 0
    in_progress_count: int
    submitted_count: int
    completed_attempts: int = 0
    pending_grading_count: int = 0
    expired_count: int
    terminated_count: int = 0
    completion_rate: float = 0.0
    average_percentage: float
    highest_percentage: float = 0.0
    lowest_percentage: float = 0.0
    pass_rate: float
    failure_rate: float = 0.0


class AdminAttemptScoreBucket(BaseModel):
    label: str
    participant_count: int


class AdminAttemptQuestionAnalysis(BaseModel):
    question_id: UUID
    question_text: str
    question_type: str
    attempt_count: int
    graded_count: int = 0
    pending_grading_count: int = 0
    correct_count: int
    incorrect_count: int
    unanswered_count: int
    correct_percentage: float | None = None
    average_score: float | None = None


class AdminAttemptListItem(BaseModel):
    id: UUID
    assessment_id: UUID
    assessment_title: str
    participant_id: UUID
    participant_name: str
    participant_code: str | None = None
    status: str
    submission_type: Literal["manual", "timeout"]
    grading_status: str
    started_at: datetime | None = None
    deadline: datetime | None = None
    submitted_at: datetime | None = None
    total_duration_seconds: int | None = None
    total_score: int | None = None
    max_possible_score: int | None = None
    percentage: float | None = None
    passed: bool | None = None


class AdminAttemptListResponse(BaseModel):
    summary: AdminAttemptSummary
    score_distribution: list[AdminAttemptScoreBucket] = Field(default_factory=list)
    question_analysis: list[AdminAttemptQuestionAnalysis] = Field(default_factory=list)
    items: list[AdminAttemptListItem]
    total: int
    page: int
    per_page: int


class AdminAttemptQuestionReview(BaseModel):
    question_id: UUID
    display_order: int
    question_text: str
    question_type: str
    points: int
    reference_answer: str | None = None
    rubric: str | None = None
    selected_option_id: UUID | None = None
    selected_option_text: str | None = None
    answer_text: str | None = None
    is_correct: bool | None = None
    answer_key_available: bool = False
    correct_option_text: str | None = None
    score_earned: int | None = None
    grading_status: str
    grading_feedback: str | None = None
    graded_by: UUID | None = None
    graded_at: datetime | None = None
    time_spent_seconds: int | None = None
    responded_at: datetime | None = None


class AdminIntegrityEvent(BaseModel):
    id: UUID
    event_type: str
    severity: str
    duration_seconds: int | None = None
    occurred_at: datetime


class AdminAttemptDetailResponse(BaseModel):
    attempt: AdminAttemptListItem
    violation_count: int
    integrity_review_status: str
    integrity_events: list[AdminIntegrityEvent] = Field(default_factory=list)
    correct_count: int | None = None
    incorrect_count: int | None = None
    unanswered_count: int | None = None
    questions: list[AdminAttemptQuestionReview]


class ManualGradeRequest(BaseModel):
    score: int = Field(ge=0, le=1000)
    feedback: str | None = Field(default=None, max_length=10000)
