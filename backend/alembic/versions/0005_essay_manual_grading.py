"""Add essay questions and manual grading fields.

Revision ID: 0005
Revises: 0004
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "0005"
down_revision: Union[str, None] = "0004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "questions",
        sa.Column(
            "question_type",
            sa.String(),
            nullable=False,
            server_default=sa.text("'multiple_choice'"),
        ),
    )
    op.add_column("questions", sa.Column("reference_answer", sa.Text(), nullable=True))
    op.add_column("questions", sa.Column("rubric", sa.Text(), nullable=True))

    op.add_column(
        "attempt_question_snapshots",
        sa.Column(
            "question_type",
            sa.String(),
            nullable=False,
            server_default=sa.text("'multiple_choice'"),
        ),
    )
    op.add_column("attempt_question_snapshots", sa.Column("reference_answer", sa.Text(), nullable=True))
    op.add_column("attempt_question_snapshots", sa.Column("rubric", sa.Text(), nullable=True))

    op.add_column(
        "assessment_attempts",
        sa.Column(
            "grading_status",
            sa.String(),
            nullable=False,
            server_default=sa.text("'not_started'"),
        ),
    )
    op.execute(
        "UPDATE assessment_attempts SET grading_status = 'complete' WHERE status = 'submitted'"
    )
    op.add_column("attempt_responses", sa.Column("answer_text", sa.Text(), nullable=True))
    op.add_column(
        "attempt_responses",
        sa.Column(
            "grading_status",
            sa.String(),
            nullable=False,
            server_default=sa.text("'not_started'"),
        ),
    )
    op.add_column("attempt_responses", sa.Column("grading_feedback", sa.Text(), nullable=True))
    op.add_column("attempt_responses", sa.Column("graded_by", sa.UUID(), nullable=True))
    op.add_column("attempt_responses", sa.Column("graded_at", sa.DateTime(), nullable=True))
    op.execute(
        "UPDATE attempt_responses SET grading_status = 'not_required' "
        "WHERE attempt_id IN (SELECT id FROM assessment_attempts WHERE status = 'submitted')"
    )
    op.create_foreign_key(
        "fk_attempt_responses_graded_by_admins",
        "attempt_responses",
        "admins",
        ["graded_by"],
        ["id"],
    )


def downgrade() -> None:
    op.drop_constraint(
        "fk_attempt_responses_graded_by_admins",
        "attempt_responses",
        type_="foreignkey",
    )
    op.drop_column("attempt_responses", "graded_at")
    op.drop_column("attempt_responses", "graded_by")
    op.drop_column("attempt_responses", "grading_feedback")
    op.drop_column("attempt_responses", "grading_status")
    op.drop_column("attempt_responses", "answer_text")
    op.drop_column("assessment_attempts", "grading_status")
    op.drop_column("attempt_question_snapshots", "rubric")
    op.drop_column("attempt_question_snapshots", "reference_answer")
    op.drop_column("attempt_question_snapshots", "question_type")
    op.drop_column("questions", "rubric")
    op.drop_column("questions", "reference_answer")
    op.drop_column("questions", "question_type")
