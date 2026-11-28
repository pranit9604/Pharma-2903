from typing import Annotated

from fastapi import APIRouter, Path, Query

from app.api.deps import AnyUser, DbSession, QaManager
from app.models import BatchStatus
from app.schemas.common import ErrorOut, Page
from app.schemas.supply_chain import BatchOut, RecallOut, RecallRequest
from app.services import supply_chain as svc

router = APIRouter(prefix="/supply-chain", tags=["Supply chain"])


@router.get("/batches", response_model=Page[BatchOut], summary="List drug batches")
async def list_batches(
    db: DbSession,
    _: AnyUser,
    hospital_site: str | None = None,
    status: BatchStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[BatchOut]:
    items, total = await svc.list_batches(db, hospital_site=hospital_site, status=status, limit=limit, offset=offset)
    return Page(items=[BatchOut.model_validate(b) for b in items], total=total, limit=limit, offset=offset)


@router.patch(
    "/batches/{batch_number}/recall",
    response_model=RecallOut,
    responses={403: {"model": ErrorOut}, 404: {"model": ErrorOut}, 409: {"model": ErrorOut}},
    summary="Recall a batch (QA Manager, e-signature required) and list the affected sites",
)
async def recall_batch(
    body: RecallRequest,
    db: DbSession,
    user: QaManager,
    batch_number: Annotated[str, Path(pattern=r"^BATCH-[0-9]{4}-[A-Z0-9]+$", examples=["BATCH-2026-N03"])],
) -> RecallOut:
    return await svc.recall_batch(db, batch_number, body.reason, body.password, user)
