"""SQLAlchemy 2.0 ORM mappings of the schema in backend/db/init.

The SQL init scripts are the source of truth (triggers, CHECK constraints,
grants), so these models never call `metadata.create_all()`.
"""

from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from uuid import UUID

from sqlalchemy import BigInteger, Boolean, Date, ForeignKey, Integer, Numeric, String, Text, text
from sqlalchemy.dialects.postgresql import ARRAY, ENUM, JSONB, TIMESTAMP
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from app.core.security import Role


class TrialGroup(StrEnum):
    ACTIVE_DRUG = "ACTIVE_DRUG"
    PLACEBO = "PLACEBO"


class BatchStatus(StrEnum):
    IN_TRANSIT = "IN_TRANSIT"
    DELIVERED = "DELIVERED"
    RECALLED = "RECALLED"


TZ = TIMESTAMP(timezone=True)
trial_group_enum = ENUM(TrialGroup, name="trial_group", create_type=False,
                        values_callable=lambda e: [m.value for m in e])
batch_status_enum = ENUM(BatchStatus, name="batch_status", create_type=False,
                         values_callable=lambda e: [m.value for m in e])
user_role_enum = ENUM(Role, name="user_role", create_type=False,
                      values_callable=lambda e: [m.value for m in e])


class Base(DeclarativeBase):
    pass


class HospitalSite(Base):
    __tablename__ = "hospital_sites"

    site_code: Mapped[str] = mapped_column(String(16), primary_key=True)
    site_name: Mapped[str] = mapped_column(Text)
    city: Mapped[str] = mapped_column(Text)
    country: Mapped[str] = mapped_column(Text)
    timezone: Mapped[str] = mapped_column(Text)


class AppUser(Base):
    __tablename__ = "app_users"

    username: Mapped[str] = mapped_column(String(120), primary_key=True)
    full_name: Mapped[str] = mapped_column(Text)
    role: Mapped[Role] = mapped_column(user_role_enum)
    site_code: Mapped[str | None] = mapped_column(ForeignKey("hospital_sites.site_code"))
    password_hash: Mapped[str] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    failed_login_attempts: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    locked_until: Mapped[datetime | None] = mapped_column(TZ)
    last_login_at: Mapped[datetime | None] = mapped_column(TZ)
    created_at: Mapped[datetime] = mapped_column(TZ, server_default=text("now()"))


class Patient(Base):
    __tablename__ = "patients"

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True,
                                     server_default=text("gen_random_uuid()"))
    patient_code: Mapped[str] = mapped_column(String(12), unique=True)
    hospital_site: Mapped[str] = mapped_column(ForeignKey("hospital_sites.site_code"))
    trial_group: Mapped[TrialGroup] = mapped_column(trial_group_enum)
    enrolled_at: Mapped[datetime] = mapped_column(TZ, server_default=text("now()"))
    created_at: Mapped[datetime] = mapped_column(TZ, server_default=text("now()"))

    readings: Mapped[list["ClinicalReading"]] = relationship(back_populates="patient", lazy="raise")


class ClinicalReading(Base):
    __tablename__ = "clinical_readings"

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True,
                                     server_default=text("gen_random_uuid()"))
    patient_id: Mapped[UUID] = mapped_column(ForeignKey("patients.id", ondelete="RESTRICT"))
    recorded_at: Mapped[datetime] = mapped_column(TZ, server_default=text("now()"))
    vitals: Mapped[dict] = mapped_column(JSONB)
    recorded_by: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(TZ, server_default=text("now()"))

    patient: Mapped[Patient] = relationship(back_populates="readings", lazy="raise")


class DrugBatch(Base):
    __tablename__ = "drug_batches"

    batch_number: Mapped[str] = mapped_column(String(32), primary_key=True)
    drug_name: Mapped[str] = mapped_column(Text)
    quantity_units: Mapped[int] = mapped_column(Integer)
    manufacturing_date: Mapped[date] = mapped_column(Date)
    expiry_date: Mapped[date] = mapped_column(Date)
    storage_temp_celsius: Mapped[Decimal] = mapped_column(Numeric(4, 1))
    hospital_site: Mapped[str] = mapped_column(ForeignKey("hospital_sites.site_code"))
    status: Mapped[BatchStatus] = mapped_column(batch_status_enum, server_default=text("'IN_TRANSIT'"))
    recall_reason: Mapped[str | None] = mapped_column(Text)
    recalled_at: Mapped[datetime | None] = mapped_column(TZ)
    recalled_by: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(TZ, server_default=text("now()"))
    updated_at: Mapped[datetime] = mapped_column(TZ, server_default=text("now()"))


class AuditLog(Base):
    """Read-only for the API: rows are written by the fn_audit_capture trigger."""

    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    table_name: Mapped[str] = mapped_column(Text)
    record_id: Mapped[str] = mapped_column(Text)
    action: Mapped[str] = mapped_column(Text)
    old_data: Mapped[dict | None] = mapped_column(JSONB)
    new_data: Mapped[dict | None] = mapped_column(JSONB)
    changed_fields: Mapped[list[str] | None] = mapped_column(ARRAY(Text))
    changed_by: Mapped[str] = mapped_column(Text)
    app_user: Mapped[str | None] = mapped_column(Text)
    changed_at: Mapped[datetime] = mapped_column(TZ)
    txid: Mapped[int] = mapped_column(BigInteger)
    prev_hash: Mapped[str] = mapped_column(Text)
    row_hash: Mapped[str] = mapped_column(Text)


__all__ = [
    "Base", "TrialGroup", "BatchStatus", "Role",
    "AppUser", "HospitalSite", "Patient", "ClinicalReading", "DrugBatch", "AuditLog",
]
