from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, computed_field

from app.models import BatchStatus
from app.schemas.common import ORMModel


class BatchOut(ORMModel):
    batch_number: str
    drug_name: str
    quantity_units: int
    manufacturing_date: date
    expiry_date: date
    storage_temp_celsius: Decimal
    hospital_site: str
    status: BatchStatus
    recall_reason: str | None
    recalled_at: datetime | None
    recalled_by: str | None
    updated_at: datetime

    @computed_field  # type: ignore[prop-decorator]
    @property
    def days_to_expiry(self) -> int:
        return (self.expiry_date - date.today()).days


class RecallRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=10, max_length=500,
                        examples=["Cold-chain excursion: logger recorded 12 °C for 4h"])
    password: str = Field(min_length=1, max_length=256,
                          description="Electronic signature: the signer re-enters their password (21 CFR 11.200)")


class AffectedSite(BaseModel):
    site_code: str
    site_name: str
    city: str
    country: str
    enrolled_patients: int


class RecallOut(BaseModel):
    batch: BatchOut
    affected_sites: list[AffectedSite]
    message: str
