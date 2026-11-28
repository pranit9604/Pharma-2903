from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.api.deps import AuditReader, DbSession
from app.schemas.audit import AuditLogPage, ChainVerificationOut
from app.services import audit as svc

router = APIRouter(prefix="/audit-logs", tags=["Compliance audit"])


@router.get(
    "",
    response_model=AuditLogPage,
    summary="Latest audit trail entries, newest first (QA Manager, Auditor)",
    description=(
        "Live view: poll with `after_id=<latest_id from the previous response>` to fetch only new rows. "
        "Page backwards with `before_id=<smallest id you have>`."
    ),
)
async def list_audit_logs(
    db: DbSession,
    _: AuditReader,
    table_name: Literal["patients", "clinical_readings", "drug_batches"] | None = None,
    record_id: str | None = None,
    action: Literal["INSERT", "UPDATE", "DELETE"] | None = None,
    app_user: str | None = None,
    after_id: Annotated[int | None, Query(ge=0)] = None,
    before_id: Annotated[int | None, Query(ge=1)] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
) -> AuditLogPage:
    return await svc.list_audit_logs(
        db, table_name=table_name, record_id=record_id, action=action, app_user=app_user,
        after_id=after_id, before_id=before_id, limit=limit,
    )


@router.get(
    "/verify",
    response_model=ChainVerificationOut,
    summary="Verify the SHA-256 hash chain (tamper detection)",
)
async def verify_chain(db: DbSession, _: AuditReader) -> ChainVerificationOut:
    return await svc.verify_chain(db)
