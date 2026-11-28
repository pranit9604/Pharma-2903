from datetime import datetime

from pydantic import BaseModel

from app.models import TrialGroup


class TrialGroupSummary(BaseModel):
    trial_group: TrialGroup
    patients: int
    readings: int
    avg_wbc_count: float | None
    avg_heart_rate: float | None
    avg_systolic: float | None
    avg_diastolic: float | None
    adverse_events: int
    serious_adverse_events: int
    patients_with_adverse_events: int
    adverse_events_per_patient: float | None


class TrialSummaryOut(BaseModel):
    generated_at: datetime
    hospital_site: str | None
    groups: list[TrialGroupSummary]
    total_patients: int
    total_readings: int
