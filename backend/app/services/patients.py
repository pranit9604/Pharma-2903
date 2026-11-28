from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, NotFoundError
from app.models import HospitalSite, Patient, TrialGroup
from app.schemas.patients import PatientCreate

_NEXT_CODE_SQL = text("""
    SELECT 'PT-' || lpad((COALESCE(max(substring(patient_code FROM 4)::int), 1000) + 1)::text, 4, '0')
      FROM patients
""")
_MAX_CODE_RETRIES = 3


async def create_patient(session: AsyncSession, data: PatientCreate) -> Patient:
    if await session.get(HospitalSite, data.hospital_site) is None:
        raise NotFoundError(f"Unknown hospital_site '{data.hospital_site}'")

    for attempt in range(_MAX_CODE_RETRIES):
        code = data.patient_code or (await session.execute(_NEXT_CODE_SQL)).scalar_one()
        patient = Patient(patient_code=code, hospital_site=data.hospital_site, trial_group=data.trial_group)
        if data.enrolled_at is not None:
            patient.enrolled_at = data.enrolled_at
        try:
            async with session.begin_nested():  # savepoint: a duplicate code doesn't poison the transaction
                session.add(patient)
        except IntegrityError:
            if data.patient_code or attempt == _MAX_CODE_RETRIES - 1:
                raise ConflictError(f"patient_code '{code}' already exists") from None
            continue  # concurrent enrolment took the generated code; try the next one
        await session.commit()
        await session.refresh(patient)
        return patient
    raise AssertionError("unreachable")


async def list_patients(
    session: AsyncSession,
    *,
    hospital_site: str | None,
    trial_group: TrialGroup | None,
    limit: int,
    offset: int,
) -> tuple[list[Patient], int]:
    filters = []
    if hospital_site:
        filters.append(Patient.hospital_site == hospital_site)
    if trial_group:
        filters.append(Patient.trial_group == trial_group)

    total = (await session.execute(select(func.count()).select_from(Patient).where(*filters))).scalar_one()
    rows = await session.scalars(
        select(Patient).where(*filters).order_by(Patient.patient_code).limit(limit).offset(offset)
    )
    return list(rows), total
