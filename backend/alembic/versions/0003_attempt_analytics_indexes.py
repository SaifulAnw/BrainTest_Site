"""Add indexes for attempt analytics queries.

Revision ID: 0003
Revises: 0002
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0003"
down_revision: Union[str, None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_index(
        "ix_assessment_attempts_assessment_id",
        "assessment_attempts",
        ["assessment_id"],
    )
    op.create_index(
        "ix_assessment_attempts_status",
        "assessment_attempts",
        ["status"],
    )
    op.create_index(
        "ix_assessment_attempts_created_at",
        "assessment_attempts",
        ["created_at"],
    )
    op.create_index(
        "ix_assessment_attempts_assessment_status",
        "assessment_attempts",
        ["assessment_id", "status"],
    )
    op.create_index(
        "ix_assessments_is_deleted",
        "assessments",
        ["is_deleted"],
    )


def downgrade() -> None:
    op.drop_index("ix_assessments_is_deleted", table_name="assessments")
    op.drop_index("ix_assessment_attempts_assessment_status", table_name="assessment_attempts")
    op.drop_index("ix_assessment_attempts_created_at", table_name="assessment_attempts")
    op.drop_index("ix_assessment_attempts_status", table_name="assessment_attempts")
    op.drop_index("ix_assessment_attempts_assessment_id", table_name="assessment_attempts")
