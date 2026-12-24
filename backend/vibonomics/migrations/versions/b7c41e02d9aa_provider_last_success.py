"""provider last success

Revision ID: b7c41e02d9aa
Revises: 842caac49300
Create Date: 2026-12-24 20:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

import vibonomics.orm


revision: str = 'b7c41e02d9aa'
down_revision: str | None = '842caac49300'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # A plain ADD COLUMN: it does not rebuild the table.
    op.add_column('provider_configs', sa.Column('last_success_at', vibonomics.orm.UTCDateTime(), nullable=True))
    # Only a provider whose last refresh worked has a known time; the rest get theirs from the next good one.
    op.execute("UPDATE provider_configs SET last_success_at = last_refresh_at WHERE last_refresh_status = 'ok'")


def downgrade() -> None:
    op.drop_column('provider_configs', 'last_success_at')
