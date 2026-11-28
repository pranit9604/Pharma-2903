-- =============================================================================
-- 01_schema.sql — Core schema for the Clinical Trial & Drug Supply Chain MVP
-- PostgreSQL 16. Runs once on first container start (empty data volume).
-- =============================================================================
\set ON_ERROR_STOP on
SET client_min_messages = warning;

BEGIN;

-- ---------------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------------
CREATE TYPE trial_group  AS ENUM ('ACTIVE_DRUG', 'PLACEBO');
CREATE TYPE batch_status AS ENUM ('IN_TRANSIT', 'DELIVERED', 'RECALLED');
CREATE TYPE user_role    AS ENUM ('INVESTIGATOR', 'QA_MANAGER', 'AUDITOR');

-- ---------------------------------------------------------------------------
-- Reference data: hospital sites (FK target keeps site names consistent)
-- ---------------------------------------------------------------------------
CREATE TABLE hospital_sites (
    site_code   VARCHAR(16)  PRIMARY KEY,            -- e.g. IN-PUN-01
    site_name   TEXT         NOT NULL,
    city        TEXT         NOT NULL,
    country     TEXT         NOT NULL,
    timezone    TEXT         NOT NULL,               -- IANA tz, e.g. Asia/Kolkata
    CONSTRAINT chk_site_code_format CHECK (site_code ~ '^[A-Z]{2}-[A-Z]{3}-[0-9]{2}$')
);

-- ---------------------------------------------------------------------------
-- app_users — accounts for JWT login. Unique user IDs, role-based access,
-- optional site scoping (investigators), and lockout after failed logins.
-- password_hash format: pbkdf2_sha256$<iterations>$<b64 salt>$<b64 hash>
-- ---------------------------------------------------------------------------
CREATE TABLE app_users (
    username               VARCHAR(120)  PRIMARY KEY,
    full_name              TEXT          NOT NULL,
    role                   user_role     NOT NULL,
    site_code              VARCHAR(16)   REFERENCES hospital_sites (site_code),
    password_hash          TEXT          NOT NULL,
    is_active              BOOLEAN       NOT NULL DEFAULT true,
    failed_login_attempts  INTEGER       NOT NULL DEFAULT 0,
    locked_until           TIMESTAMPTZ,
    last_login_at          TIMESTAMPTZ,
    created_at             TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT chk_username_format CHECK (username ~ '^[A-Za-z0-9._@+-]{3,120}$'),
    -- Investigators work at exactly one site; sponsor/regulator roles span all sites
    CONSTRAINT chk_investigator_site CHECK (role <> 'INVESTIGATOR' OR site_code IS NOT NULL)
);

-- ---------------------------------------------------------------------------
-- patients — pseudonymised trial participants (no direct identifiers / PHI)
-- ---------------------------------------------------------------------------
CREATE TABLE patients (
    id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_code   VARCHAR(12)  NOT NULL UNIQUE,
    hospital_site  VARCHAR(16)  NOT NULL REFERENCES hospital_sites (site_code),
    trial_group    trial_group  NOT NULL,
    enrolled_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT chk_patient_code_format CHECK (patient_code ~ '^PT-[0-9]{4,6}$')
);

CREATE INDEX ix_patients_site_group ON patients (hospital_site, trial_group);
CREATE INDEX ix_patients_trial_group ON patients (trial_group);

-- ---------------------------------------------------------------------------
-- clinical_readings — vitals/labs as JSONB, shape enforced by CHECK
--   vitals = {
--     "bp":             {"systolic": 120, "diastolic": 80},   -- mmHg
--     "heart_rate":     72,                                    -- bpm
--     "wbc_count":      6.4,                                   -- x10^9/L
--     "adverse_events": [{"term": "Nausea", "severity": "MILD", "serious": false}]
--   }
-- ---------------------------------------------------------------------------
CREATE TABLE clinical_readings (
    id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id   UUID         NOT NULL REFERENCES patients (id) ON DELETE RESTRICT,
    recorded_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    vitals       JSONB        NOT NULL,
    recorded_by  TEXT         NOT NULL,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT chk_vitals_shape CHECK (
            jsonb_typeof(vitals) = 'object'
        AND vitals ?& ARRAY['bp', 'heart_rate', 'wbc_count', 'adverse_events']
        AND jsonb_typeof(vitals -> 'bp') = 'object'
        AND jsonb_typeof(vitals -> 'bp' -> 'systolic')  = 'number'
        AND jsonb_typeof(vitals -> 'bp' -> 'diastolic') = 'number'
        AND jsonb_typeof(vitals -> 'heart_rate')        = 'number'
        AND jsonb_typeof(vitals -> 'wbc_count')         = 'number'
        AND jsonb_typeof(vitals -> 'adverse_events')    = 'array'
    ),
    CONSTRAINT chk_vitals_ranges CHECK (
            (vitals ->> 'heart_rate')::numeric BETWEEN 20 AND 250
        AND (vitals ->> 'wbc_count')::numeric  BETWEEN 0 AND 100
    )
);

CREATE INDEX ix_readings_patient_time ON clinical_readings (patient_id, recorded_at DESC);
-- Containment queries, e.g. vitals @> '{"adverse_events":[{"serious":true}]}'
CREATE INDEX ix_readings_vitals_gin ON clinical_readings USING GIN (vitals jsonb_path_ops);

-- ---------------------------------------------------------------------------
-- drug_batches — investigational product inventory per site
-- ---------------------------------------------------------------------------
CREATE TABLE drug_batches (
    batch_number          VARCHAR(32)   PRIMARY KEY,
    drug_name             TEXT          NOT NULL,
    quantity_units        INTEGER       NOT NULL CHECK (quantity_units >= 0),
    manufacturing_date    DATE          NOT NULL,
    expiry_date           DATE          NOT NULL,
    storage_temp_celsius  NUMERIC(4,1)  NOT NULL CHECK (storage_temp_celsius BETWEEN -80 AND 30),
    hospital_site         VARCHAR(16)   NOT NULL REFERENCES hospital_sites (site_code),
    status                batch_status  NOT NULL DEFAULT 'IN_TRANSIT',
    recall_reason         TEXT,
    recalled_at           TIMESTAMPTZ,
    recalled_by           TEXT,          -- e-signature manifestation: "Full Name (username)"
    created_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT chk_batch_number_format CHECK (batch_number ~ '^BATCH-[0-9]{4}-[A-Z0-9]+$'),
    CONSTRAINT chk_expiry_after_mfg    CHECK (expiry_date > manufacturing_date),
    CONSTRAINT chk_recall_fields       CHECK (
        status <> 'RECALLED'
        OR (recalled_at IS NOT NULL AND recall_reason IS NOT NULL AND recalled_by IS NOT NULL)
    )
);

CREATE INDEX ix_batches_site_status ON drug_batches (hospital_site, status);
CREATE INDEX ix_batches_expiry      ON drug_batches (expiry_date);

-- Business rules: RECALLED is terminal; stamp recalled_at / updated_at.
CREATE OR REPLACE FUNCTION fn_drug_batches_before_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.status = 'RECALLED' AND NEW.status <> 'RECALLED' THEN
        RAISE EXCEPTION 'Batch % is RECALLED; status cannot be changed to %',
            OLD.batch_number, NEW.status
            USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.status = 'RECALLED' AND OLD.status <> 'RECALLED' THEN
        NEW.recalled_at := COALESCE(NEW.recalled_at, now());
    END IF;

    IF NEW IS DISTINCT FROM OLD THEN
        NEW.updated_at := now();
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_drug_batches_before_update
    BEFORE UPDATE ON drug_batches
    FOR EACH ROW EXECUTE FUNCTION fn_drug_batches_before_update();

COMMIT;
