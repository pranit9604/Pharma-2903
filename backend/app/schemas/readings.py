from datetime import datetime
from typing import Literal, Self
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from app.schemas.common import ORMModel


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class BloodPressure(_Strict):
    systolic: int = Field(ge=50, le=260, description="mmHg")
    diastolic: int = Field(ge=30, le=160, description="mmHg")

    @model_validator(mode="after")
    def systolic_above_diastolic(self) -> Self:
        if self.systolic <= self.diastolic:
            raise ValueError("systolic must be greater than diastolic")
        return self


class AdverseEvent(_Strict):
    term: str = Field(min_length=2, max_length=120, examples=["Nausea"])
    severity: Literal["MILD", "MODERATE", "SEVERE"]
    serious: bool = Field(default=False, description="Serious adverse event (SAE) flag")


class Vitals(_Strict):
    """Stored as-is in clinical_readings.vitals (JSONB). The database CHECK constraint enforces the same shape."""

    bp: BloodPressure
    heart_rate: int = Field(ge=20, le=250, description="bpm")
    wbc_count: float = Field(ge=0, le=100, description="x10^9/L")
    adverse_events: list[AdverseEvent] = Field(default_factory=list, max_length=50)


class ReadingCreate(_Strict):
    patient_id: UUID | None = None
    patient_code: str | None = Field(default=None, pattern=r"^PT-[0-9]{4,6}$")
    recorded_at: AwareDatetime | None = Field(default=None, description="Defaults to now.")
    # recorded_by is always the authenticated user. It is never taken from the request body.
    vitals: Vitals

    @model_validator(mode="after")
    def exactly_one_patient_ref(self) -> Self:
        if (self.patient_id is None) == (self.patient_code is None):
            raise ValueError("provide exactly one of patient_id or patient_code")
        return self


class ReadingOut(ORMModel):
    id: UUID
    patient_id: UUID
    patient_code: str
    recorded_at: datetime
    recorded_by: str
    vitals: Vitals
    created_at: datetime
