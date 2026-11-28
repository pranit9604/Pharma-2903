from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError, ValidationError
from app.models import ClinicalReading, Patient
from app.schemas.readings import ReadingCreate, ReadingOut

if TYPE_CHECKING:
    from app.api.deps import CurrentUser


def _to_out(reading: ClinicalReading, patient_code: str) -> ReadingOut:
    return ReadingOut(
        id=reading.id,
        patient_id=reading.patient_id,
        patient_code=patient_code,
        recorded_at=reading.recorded_at,
        recorded_by=reading.recorded_by,
        vitals=reading.vitals,
        created_at=reading.created_at,
    )


async def create_reading(session: AsyncSession, data: ReadingCreate, user: "CurrentUser") -> ReadingOut:
    if data.patient_id is not None:
        patient = await session.get(Patient, data.patient_id)
    else:
        patient = await session.scalar(select(Patient).where(Patient.patient_code == data.patient_code))
    if patient is None:
        raise NotFoundError(f"Patient {data.patient_id or data.patient_code} not found")
    user.ensure_site(patient.hospital_site)

    recorded_at = data.recorded_at or datetime.now(UTC)
    if recorded_at < patient.enrolled_at:
        raise ValidationError("recorded_at cannot be before the patient's enrolment date")
    if recorded_at > datetime.now(UTC):
        raise ValidationError("recorded_at cannot be in the future")

    reading = ClinicalReading(
        patient_id=patient.id,
        recorded_at=recorded_at,
        recorded_by=user.username,
        vitals=data.vitals.model_dump(mode="json"),
    )
    session.add(reading)
    await session.commit()
    await session.refresh(reading)
    return _to_out(reading, patient.patient_code)


async def list_readings(
    session: AsyncSession,
    *,
    patient_id: UUID | None,
    patient_code: str | None,
    hospital_site: str | None,
    limit: int,
    offset: int,
) -> tuple[list[ReadingOut], int]:
    filters = []
    if hospital_site:
        filters.append(Patient.hospital_site == hospital_site)
    if patient_id:
        filters.append(ClinicalReading.patient_id == patient_id)
    if patient_code:
        filters.append(Patient.patient_code == patient_code)

    base = select(ClinicalReading, Patient.patient_code).join(Patient, Patient.id == ClinicalReading.patient_id)
    total = (await session.execute(
        select(func.count()).select_from(ClinicalReading)
        .join(Patient, Patient.id == ClinicalReading.patient_id).where(*filters)
    )).scalar_one()
    rows = await session.execute(
        base.where(*filters).order_by(ClinicalReading.recorded_at.desc()).limit(limit).offset(offset)
    )
    return [_to_out(r, code) for r, code in rows.all()], total
