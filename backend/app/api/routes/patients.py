from typing import Annotated

from fastapi import APIRouter, Query, status
from sqlalchemy import select

from app.api.deps import AnyUser, ClinicalReader, DbSession, Investigator
from app.models import HospitalSite, TrialGroup
from app.schemas.common import ErrorOut, Page, SiteOut
from app.schemas.patients import PatientCreate, PatientOut
from app.services import patients as svc

router = APIRouter(tags=["Patients"])


@router.post(
    "/patients",
    response_model=PatientOut,
    status_code=status.HTTP_201_CREATED,
    responses={403: {"model": ErrorOut}, 404: {"model": ErrorOut}, 409: {"model": ErrorOut}},
    summary="Enrol a patient (Investigator, own site only)",
)
async def create_patient(body: PatientCreate, db: DbSession, user: Investigator) -> PatientOut:
    user.ensure_site(body.hospital_site)
    return PatientOut.model_validate(await svc.create_patient(db, body))


@router.get(
    "/patients",
    response_model=Page[PatientOut],
    responses={403: {"model": ErrorOut}},
    summary="List patients (Investigator: own site only; Auditor: all)",
)
async def list_patients(
    db: DbSession,
    user: ClinicalReader,
    hospital_site: Annotated[str | None, Query(examples=["IN-PUN-01"])] = None,
    trial_group: TrialGroup | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[PatientOut]:
    if hospital_site:
        user.ensure_site(hospital_site)
    site = user.site_code or hospital_site
    items, total = await svc.list_patients(db, hospital_site=site, trial_group=trial_group, limit=limit, offset=offset)
    return Page(items=[PatientOut.model_validate(p) for p in items], total=total, limit=limit, offset=offset)


@router.get("/sites", response_model=list[SiteOut], tags=["Reference data"], summary="List hospital sites")
async def list_sites(db: DbSession, _: AnyUser) -> list[SiteOut]:
    rows = await db.scalars(select(HospitalSite).order_by(HospitalSite.site_code))
    return [SiteOut.model_validate(s) for s in rows]
