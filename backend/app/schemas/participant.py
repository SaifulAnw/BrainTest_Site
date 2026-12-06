from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

QuestionType = Literal["multiple_choice", "essay"]

IntegrityEventType = Literal[
    "fullscreen_exit",
    "tab_hidden",
    "focus_lost",
    "copy_blocked",
    "cut_blocked",
    "paste_blocked",
]

IntegrityAction = Literal["none", "warn", "flag", "terminate"]


class ParticipantStartRequest(BaseModel):
    access_token: str = Field(..., min_length=1, max_length=255)
    full_name: str = Field(..., min_length=1, max_length=150)
    email: str | None = Field(default=None, max_length=255)
    participant_code: str | None = Field(default=None, max_length=100)
    session_token: str | None = Field(default=None, max_length=255)


class SnapshotOptionOut(BaseModel):
    id: UUID
    option_text: str


class SnapshotQuestionOut(BaseModel):
    question_id: UUID
    display_order: int
    question_text: str
    question_type: QuestionType
    points: int
    options: list[SnapshotOptionOut]


class ParticipantAttemptOut(BaseModel):
    id: UUID
    assessment_id: UUID
    assessment_title: str
    status: str
    grading_status: str
    started_at: datetime | None
    deadline: datetime | None
    duration_seconds: int
    show_results_to_participant: bool
    require_fullscreen: bool
    disable_copy_paste: bool
    max_violations: int
    violation_action: Literal["warn", "flag", "terminate"]


class IntegrityEventRequest(BaseModel):
    event_id: UUID
    event_type: IntegrityEventType
    duration_seconds: int | None = Field(default=None, ge=0, le=86400)


class IntegrityEventResponse(BaseModel):
    event_id: UUID
    violation_count: int
    max_violations: int
    integrity_review_status: str
    attempt_status: str
    action_applied: IntegrityAction
    duplicate: bool = False


class SaveAnswerRequest(BaseModel):
    question_id: UUID
    selected_option_id: UUID | None = None
    answer_text: str | None = Field(default=None, max_length=50000)
    session_token: str | None = Field(default=None, max_length=255)
    time_spent_seconds: int = Field(default=0, ge=0, le=86400)


class SavedAnswerOut(BaseModel):
    question_id: UUID
    selected_option_id: UUID | None
    answer_text: str | None = None
    responded_at: datetime | None


class SubmitAttemptRequest(BaseModel):
    session_token: str | None = Field(default=None, max_length=255)


class SubmitAttemptResponse(BaseModel):
    attempt_id: UUID
    status: str
    submission_type: Literal["manual", "timeout"]
    grading_status: str
    submitted_at: datetime
    total_score: int | None = None
    max_possible_score: int | None = None
    percentage: float | None = None
    correct_count: int | None = None
    incorrect_count: int | None = None
    unanswered_count: int | None = None
    passed: bool | None = None
    show_results_to_participant: bool


class ParticipantStartResponse(BaseModel):
    session_token: str | None = None
    resumed: bool = False
    attempt: ParticipantAttemptOut
    questions: list[SnapshotQuestionOut]
    saved_answers: list[SavedAnswerOut] = []


class AttemptStateResponse(BaseModel):
    attempt: ParticipantAttemptOut
    questions: list[SnapshotQuestionOut]
    saved_answers: list[SavedAnswerOut]
    submission: SubmitAttemptResponse | None = None
