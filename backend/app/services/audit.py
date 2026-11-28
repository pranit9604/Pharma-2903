from datetime import UTC, datetime

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog
from app.schemas.audit import AuditLogOut, AuditLogPage, ChainProblem, ChainVerificationOut


async def list_audit_logs(
    session: AsyncSession,
    *,
    table_name: str | None,
    record_id: str | None,
    action: str | None,
    app_user: str | None,
    after_id: int | None,
    before_id: int | None,
    limit: int,
) -> AuditLogPage:
    filters = []
    if table_name:
        filters.append(AuditLog.table_name == table_name)
    if record_id:
        filters.append(AuditLog.record_id == record_id)
    if action:
        filters.append(AuditLog.action == action)
    if app_user:
        filters.append(AuditLog.app_user == app_user)
    if after_id is not None:
        filters.append(AuditLog.id > after_id)
    if before_id is not None:
        filters.append(AuditLog.id < before_id)

    rows = await session.scalars(select(AuditLog).where(*filters).order_by(AuditLog.id.desc()).limit(limit))
    latest_id = (await session.execute(select(func.max(AuditLog.id)))).scalar_one()
    return AuditLogPage(items=[AuditLogOut.model_validate(r) for r in rows], latest_id=latest_id)


async def verify_chain(session: AsyncSession) -> ChainVerificationOut:
    problems = [ChainProblem(**r) for r in
                (await session.execute(text("SELECT audit_id, problem FROM verify_audit_chain()"))).mappings()]
    checked = (await session.execute(select(func.count()).select_from(AuditLog))).scalar_one()
    return ChainVerificationOut(
        intact=not problems, checked_rows=checked, problems=problems, verified_at=datetime.now(UTC)
    )
