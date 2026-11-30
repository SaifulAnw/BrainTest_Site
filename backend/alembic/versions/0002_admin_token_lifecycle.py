"""Add admin token lifecycle fields.

Revision ID: 0002
Revises: 0001
"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("admins", sa.Column("token_version", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("admins", sa.Column("refresh_token_jti", sa.String(), nullable=True))


def downgrade() -> None:
    op.drop_column("admins", "refresh_token_jti")
    op.drop_column("admins", "token_version")
