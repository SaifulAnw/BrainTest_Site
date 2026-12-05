import uuid
from datetime import datetime, timezone

from sqlalchemy import Index
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def _utc_now_naive() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Admin(Base):
    __tablename__ = "admins"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(unique=True)
    hashed_password: Mapped[str]
    full_name: Mapped[str]
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(default=_utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(
        default=_utc_now_naive,
        onupdate=_utc_now_naive,
    )
    token_version: Mapped[int] = mapped_column(default=0)
    refresh_token_jti: Mapped[str | None] = mapped_column(default=None)

    __table_args__ = (Index("idx_admins_email", "email", unique=True),)
