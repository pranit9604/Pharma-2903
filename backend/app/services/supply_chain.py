from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.auth import verify_signature

from app.core.errors import ConflictError, NotFoundError
from app.models import BatchStatus, DrugBatch
from app.schemas.supply_chain import AffectedSite, BatchOut, RecallOut

if TYPE_CHECKING:
    from app.api.deps import CurrentUser

# Written as a join from the batch to its sites, so moving to a
# batch_shipments (one batch -> many sites) table only changes this query.
_AFFECTED_SITES_SQL = text("""
SELECT s.site_code, s.site_name, s.city, s.country,
       count(p.id) AS enrolled_patients
  FROM drug_batches b
  JOIN hospital_sites s ON s.site_code = b.hospital_site
  LEFT JOIN patients p  ON p.hospital_site = s.site_code
 WHERE b.batch_number = :batch_number
 GROUP BY s.site_code, s.site_name, s.city, s.country
 ORDER BY s.site_code
""")


async def list_batches(
    session: AsyncSession,
    *,
    hospital_site: str | None,
    status: BatchStatus | None,
    limit: int,
    offset: int,
) -> tuple[list[DrugBatch], int]:
    filters = []
    if hospital_site:
        filters.append(DrugBatch.hospital_site == hospital_site)
    if status:
        filters.append(DrugBatch.status == status)

    total = (await session.execute(select(func.count()).select_from(DrugBatch).where(*filters))).scalar_one()
    rows = await session.scalars(
        select(DrugBatch).where(*filters)
        .order_by(DrugBatch.hospital_site, DrugBatch.batch_number).limit(limit).offset(offset)
    )
    return list(rows), total


async def recall_batch(
    session: AsyncSession, batch_number: str, reason: str, password: str, user: CurrentUser
) -> RecallOut:
    # E-signature first, before taking any lock: the signer re-enters their password
    await verify_signature(session, user.username, password)

    # Row lock: two QA users recalling at once can't both "win".
    batch = await session.get(DrugBatch, batch_number, with_for_update=True)
    if batch is None:
        raise NotFoundError(f"Batch {batch_number} not found")
    if batch.status == BatchStatus.RECALLED:
        raise ConflictError(f"Batch {batch_number} was already recalled at {batch.recalled_at:%Y-%m-%d %H:%M %Z}")

    batch.status = BatchStatus.RECALLED
    batch.recall_reason = reason
    batch.recalled_by = user.signature        # signature manifestation: printed name + ID
    await session.flush()             # BEFORE-UPDATE trigger stamps recalled_at / updated_at
    await session.refresh(batch)

    sites = [AffectedSite(**r) for r in
             (await session.execute(_AFFECTED_SITES_SQL, {"batch_number": batch_number})).mappings()]
    await session.commit()

    return RecallOut(
        batch=BatchOut.model_validate(batch),
        affected_sites=sites,
        message=f"Batch {batch_number} recalled, e-signed by {user.signature}. Notify {len(sites)} site(s): "
                + ", ".join(f"{s.site_name} ({s.city})" for s in sites),
    )
