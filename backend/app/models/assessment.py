import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Index, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class Assessment(Base):
    __tablename__ = "assessments"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    title: Mapped[str]
    description: Mapped[str | None]
    instructions: Mapped[str | None]
    duration_seconds: Mapped[int] = mapped_column(default=0)
    passing_score: Mapped[int] = mapped_column(default=0)
    status: Mapped[str] = mapped_column(default="draft")  # draft/published/archived
    randomize_questions: Mapped[bool] = mapped_column(default=False)
    question_count: Mapped[int | None]
    max_attempts: Mapped[int] = mapped_column(default=1)
    require_fullscreen: Mapped[bool] = mapped_column(default=False)
    disable_copy_paste: Mapped[bool] = mapped_column(default=False)
    max_violations: Mapped[int] = mapped_column(default=5)
    violation_action: Mapped[str] = mapped_column(default="warn")  # warn/flag/terminate
    show_results_to_participant: Mapped[bool] = mapped_column(default=True)
    require_email: Mapped[bool] = mapped_column(default=False)
    require_participant_id: Mapped[bool] = mapped_column(default=False)
    available_from: Mapped[datetime | None]
    available_until: Mapped[datetime | None]
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("admins.id"))
    is_deleted: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(default=datetime.utcnow, onupdate=datetime.utcnow)
    __table_args__ = (
        Index("idx_assessments_status", "status"),
        Index("idx_assessments_created_by", "created_by"),
        Index("ix_assessments_is_deleted", "is_deleted"),
    )


class AssessmentAccessToken(Base):
    __tablename__ = "assessment_access_tokens"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    assessment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("assessments.id"))
    token_hash: Mapped[str] = mapped_column("token", unique=True)
    label: Mapped[str | None]
    is_active: Mapped[bool] = mapped_column(default=True)
    expires_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(default=datetime.utcnow)

    __table_args__ = (
        Index(
            "idx_tokens_token",
            "token",
            postgresql_where=text("is_active = TRUE"),
        ),
    )


class AssessmentQuestion(Base):
    __tablename__ = "assessment_questions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    assessment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("assessments.id"))
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("questions.id"))
    display_order: Mapped[int] = mapped_column(default=0)

    __table_args__ = (UniqueConstraint("assessment_id", "question_id"),)
