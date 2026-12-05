"""Hash existing assessment access tokens in place.

Revision ID: 0004
Revises: 0003
"""

import hashlib
import re
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "0004"
down_revision: Union[str, None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    tokens = sa.table(
        "assessment_access_tokens",
        sa.column("id", sa.Uuid()),
        sa.column("token", sa.String()),
    )
    connection = op.get_bind()
    rows = connection.execute(sa.select(tokens.c.id, tokens.c.token)).all()
    for token_id, raw_token in rows:
        if re.fullmatch(r"[a-f0-9]{64}", raw_token):
            continue
        connection.execute(
            sa.update(tokens)
            .where(tokens.c.id == token_id)
            .values(token=hashlib.sha256(raw_token.encode()).hexdigest())
        )


def downgrade() -> None:
    raise RuntimeError("Assessment access-token hashes cannot be reversed; restore a pre-migration backup instead.")
