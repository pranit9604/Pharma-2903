from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, status

from app.api.deps import ClinicalReader, DbSession, Investigator
from app.schemas.common import ErrorOut, Page
from app.schemas.readings import ReadingCreate, ReadingOut
from app.services import readings as svc

router = APIRouter(tags=["Clinical readings"])


@router.post(
    "/readings",
    response_model=ReadingOut,
    status_code=status.HTTP_201_CREATED,
    responses={403: {"model": ErrorOut}, 404: {"model": ErrorOut}, 422: {"model": ErrorOut}},
    summary="Record patient vitals as JSONB (Investigator, own-site patients only)",
)
async def create_reading(body: ReadingCreate, db: DbSession, user: Investigator) -> ReadingOut:
    return await svc.create_reading(db, body, user)


@router.get(
    "/readings",
    response_model=Page[ReadingOut],
    summary="List readings, newest first (Investigator: own site only; Auditor: all)",
)
async def list_readings(
    db: DbSession,
    user: ClinicalReader,
    patient_id: UUID | None = None,
    patient_code: Annotated[str | None, Query(pattern=r"^PT-[0-9]{4,6}$")] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[ReadingOut]:
    items, total = await svc.list_readings(
        db, patient_id=patient_id, patient_code=patient_code, hospital_site=user.site_code,
        limit=limit, offset=offset,
    )
    return Page(items=items, total=total, limit=limit, offset=offset)
