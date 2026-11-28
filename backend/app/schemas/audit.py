from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel

from app.schemas.common import ORMModel


class AuditLogOut(ORMModel):
    id: int
    table_name: str
    record_id: str
    action: Literal["INSERT", "UPDATE", "DELETE"]
    old_data: dict[str, Any] | None
    new_data: dict[str, Any] | None
    changed_fields: list[str] | None
    changed_by: str
    app_user: str | None
    changed_at: datetime
    row_hash: str


class AuditLogPage(BaseModel):
    items: list[AuditLogOut]
    latest_id: int | None
    """Highest id in the table. Poll with `after_id=<latest_id>` to get only new rows."""


class ChainProblem(BaseModel):
    audit_id: int
    problem: str


class ChainVerificationOut(BaseModel):
    intact: bool
    checked_rows: int
    problems: list[ChainProblem]
    verified_at: datetime
