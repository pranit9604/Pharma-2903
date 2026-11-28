from datetime import datetime
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from app.models import TrialGroup
from app.schemas.common import ORMModel


class PatientCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_code: str | None = Field(
        default=None, pattern=r"^PT-[0-9]{4,6}$",
        description="Pseudonymised code. Omit it and the server assigns the next free PT-xxxx.",
        examples=["PT-1019"],
    )
    hospital_site: str = Field(pattern=r"^[A-Z]{2}-[A-Z]{3}-[0-9]{2}$", examples=["IN-PUN-01"])
    trial_group: TrialGroup
    enrolled_at: AwareDatetime | None = Field(default=None, description="Defaults to now (server time).")


class PatientOut(ORMModel):
    id: UUID
    patient_code: str
    hospital_site: str
    trial_group: TrialGroup
    enrolled_at: datetime
    created_at: datetime
