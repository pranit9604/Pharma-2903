from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import AnyUser, DbSession
from app.schemas.analytics import TrialSummaryOut
from app.services import analytics as svc

router = APIRouter(prefix="/analytics", tags=["Analytics"])


@router.get(
    "/trial-summary",
    response_model=TrialSummaryOut,
    summary="Active drug vs placebo: patient counts, average labs, adverse events",
)
async def trial_summary(
    db: DbSession,
    _: AnyUser,
    hospital_site: Annotated[str | None, Query(examples=["GB-LON-01"])] = None,
) -> TrialSummaryOut:
    return await svc.trial_summary(db, hospital_site)
