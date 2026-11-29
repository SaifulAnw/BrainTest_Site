import uuid
from datetime import datetime

from sqlalchemy import JSON, ForeignKey, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class AssessmentAttempt(Base):
    __tablename__ = "assessment_attempts"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    assessment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("assessments.id"))
    participant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("participants.id"))
    status: Mapped[str] = mapped_column(default="created")  # created/in_progress/submitted/expired/terminated
    started_at: Mapped[datetime | None]
    submitted_at: Mapped[datetime | None]
    deadline: Mapped[datetime | None]
    total_duration_seconds: Mapped[int | None]
    total_score: Mapped[int | None]
    max_possible_score: Mapped[int | None]
    percentage: Mapped[float | None]
    correct_count: Mapped[int | None]
    incorrect_count: Mapped[int | None]
    unanswered_count: Mapped[int | None]
    passed: Mapped[bool | None]
    integrity_review_status: Mapped[str] = mapped_column(default="no_issues")  # no_issues/needs_review/flagged
    violation_count: Mapped[int] = mapped_column(default=0)
    recovery_token_hash: Mapped[str | None]
    recovery_token_expires_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(default=datetime.utcnow, onupdate=datetime.utcnow)


class AttemptQuestionSnapshot(Base):
    __tablename__ = "attempt_question_snapshots"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    attempt_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("assessment_attempts.id", ondelete="CASCADE"))
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("questions.id"))
    question_text: Mapped[str]
    points: Mapped[int]
    display_order: Mapped[int]
    options: Mapped[dict] = mapped_column(JSON)
    snapshotted_at: Mapped[datetime] = mapped_column(default=datetime.utcnow)

    __table_args__ = (UniqueConstraint("attempt_id", "question_id"),)


class AttemptResponse(Base):
    __tablename__ = "attempt_responses"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    attempt_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("assessment_attempts.id", ondelete="CASCADE"))
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("questions.id"))
    selected_option_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("question_options.id"), nullable=True
    )
    is_correct: Mapped[bool | None]
    score_earned: Mapped[int | None]
    time_spent_seconds: Mapped[int] = mapped_column(default=0)
    responded_at: Mapped[datetime | None]
    updated_at: Mapped[datetime] = mapped_column(default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (UniqueConstraint("attempt_id", "question_id"),)


class QuestionTimeRecord(Base):
    __tablename__ = "question_time_records"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    attempt_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("assessment_attempts.id", ondelete="CASCADE"))
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("questions.id"))
    first_viewed_at: Mapped[datetime | None]
    last_viewed_at: Mapped[datetime | None]
    accumulated_seconds: Mapped[int] = mapped_column(default=0)
    view_count: Mapped[int] = mapped_column(default=0)

    __table_args__ = (UniqueConstraint("attempt_id", "question_id"),)


class TimeIntervalLog(Base):
    __tablename__ = "time_interval_logs"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)  # this IS the client interval_id
    attempt_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("assessment_attempts.id", ondelete="CASCADE"))
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("questions.id"))
    interval_seconds: Mapped[int]
    page_visible: Mapped[bool] = mapped_column(default=True)
    recorded_at: Mapped[datetime] = mapped_column(default=datetime.utcnow)
