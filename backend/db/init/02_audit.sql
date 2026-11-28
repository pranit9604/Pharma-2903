-- =============================================================================
-- 02_audit.sql — Immutable, tamper-evident audit trail (21 CFR Part 11 style)
--
--  * AFTER INSERT/UPDATE/DELETE row triggers on clinical tables write to
--    audit_logs automatically; the application never writes to it directly.
--  * audit_logs is append-only: UPDATE / DELETE / TRUNCATE raise an error,
--    even for the table owner (unless triggers are deliberately disabled).
--  * Each row carries a SHA-256 hash chained to the previous row, so any
--    out-of-band edit is detectable with verify_audit_chain().
--  * The end user is captured from the session setting `app.current_user`,
--    which the FastAPI backend sets per transaction:
--        SELECT set_config('app.current_user', 'dr.chen@nyc01', true);
-- =============================================================================
\set ON_ERROR_STOP on
SET client_min_messages = warning;

BEGIN;

CREATE TABLE audit_logs (
    id              BIGINT       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    table_name      TEXT         NOT NULL,
    record_id       TEXT         NOT NULL,            -- UUID or batch_number
    action          TEXT         NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
    old_data        JSONB,
    new_data        JSONB,
    changed_fields  TEXT[],                           -- UPDATE only
    changed_by      TEXT         NOT NULL,            -- database login role
    app_user        TEXT,                             -- end user from app.current_user
    changed_at      TIMESTAMPTZ  NOT NULL,
    txid            BIGINT       NOT NULL,
    prev_hash       TEXT         NOT NULL CHECK (length(prev_hash) = 64),
    row_hash        TEXT         NOT NULL UNIQUE CHECK (length(row_hash) = 64)
);

CREATE INDEX ix_audit_changed_at ON audit_logs (changed_at DESC);
CREATE INDEX ix_audit_record     ON audit_logs (table_name, record_id);

-- ---------------------------------------------------------------------------
-- Deterministic row hash over every audited column
-- (epoch avoids TimeZone-dependent text formatting; JSON-encoding each field
--  avoids delimiter ambiguity and distinguishes NULL from '').
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION audit_row_hash(
    p_prev_hash      TEXT,
    p_table          TEXT,
    p_record_id      TEXT,
    p_action         TEXT,
    p_old            JSONB,
    p_new            JSONB,
    p_changed_fields TEXT[],
    p_changed_by     TEXT,
    p_app_user       TEXT,
    p_changed_at     TIMESTAMPTZ,
    p_txid           BIGINT
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT encode(
        sha256(convert_to(
            jsonb_build_array(
                p_prev_hash, p_table, p_record_id, p_action,
                p_old, p_new, to_jsonb(p_changed_fields),
                p_changed_by, p_app_user,
                extract(epoch FROM p_changed_at)::text,
                p_txid
            )::text,
            'UTF8')),
        'hex');
$$;

-- ---------------------------------------------------------------------------
-- Generic capture trigger. TG_ARGV[0] = primary-key column name.
-- SECURITY DEFINER: the app role has no INSERT privilege on audit_logs.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_audit_capture()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_old      JSONB;
    v_new      JSONB;
    v_changed  TEXT[];
    v_record   TEXT;
    v_prev     TEXT;
    v_ts       TIMESTAMPTZ;
    v_user     TEXT := NULLIF(current_setting('app.current_user', true), '');
    v_txid     BIGINT := txid_current();
BEGIN
    IF TG_OP <> 'INSERT' THEN v_old := to_jsonb(OLD); END IF;
    IF TG_OP <> 'DELETE' THEN v_new := to_jsonb(NEW); END IF;

    IF TG_OP = 'UPDATE' THEN
        SELECT array_agg(n.key ORDER BY n.key)
          INTO v_changed
          FROM jsonb_each(v_new) AS n
         WHERE n.value IS DISTINCT FROM (v_old -> n.key);

        IF v_changed IS NULL THEN
            RETURN NULL;                      -- no-op UPDATE: nothing to audit
        END IF;
    END IF;

    v_record := COALESCE(v_new, v_old) ->> TG_ARGV[0];

    -- Serialise chain appends so prev_hash always points at the latest row.
    PERFORM pg_advisory_xact_lock(hashtext('audit_logs_hash_chain'));

    SELECT a.row_hash INTO v_prev
      FROM audit_logs a
     ORDER BY a.id DESC
     LIMIT 1;

    v_prev := COALESCE(v_prev, repeat('0', 64));   -- genesis
    v_ts   := clock_timestamp();

    INSERT INTO audit_logs (
        table_name, record_id, action, old_data, new_data, changed_fields,
        changed_by, app_user, changed_at, txid, prev_hash, row_hash
    ) VALUES (
        TG_TABLE_NAME, v_record, TG_OP, v_old, v_new, v_changed,
        session_user, v_user, v_ts, v_txid, v_prev,
        audit_row_hash(v_prev, TG_TABLE_NAME, v_record, TG_OP, v_old, v_new,
                       v_changed, session_user, v_user, v_ts, v_txid)
    );

    RETURN NULL;                              -- AFTER trigger: result ignored
END;
$$;

CREATE TRIGGER trg_audit_clinical_readings
    AFTER INSERT OR UPDATE OR DELETE ON clinical_readings
    FOR EACH ROW EXECUTE FUNCTION fn_audit_capture('id');

CREATE TRIGGER trg_audit_drug_batches
    AFTER INSERT OR UPDATE OR DELETE ON drug_batches
    FOR EACH ROW EXECUTE FUNCTION fn_audit_capture('batch_number');

-- Enrolment/randomisation changes are audited too (beyond the minimum spec).
CREATE TRIGGER trg_audit_patients
    AFTER INSERT OR UPDATE OR DELETE ON patients
    FOR EACH ROW EXECUTE FUNCTION fn_audit_capture('id');

-- ---------------------------------------------------------------------------
-- Append-only enforcement
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_audit_logs_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only: % is not permitted', TG_OP
        USING ERRCODE = 'insufficient_privilege',
              HINT    = 'Audit records can never be modified or removed.';
END;
$$;

CREATE TRIGGER trg_audit_logs_no_update_delete
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION fn_audit_logs_immutable();

CREATE TRIGGER trg_audit_logs_no_truncate
    BEFORE TRUNCATE ON audit_logs
    FOR EACH STATEMENT EXECUTE FUNCTION fn_audit_logs_immutable();

-- ---------------------------------------------------------------------------
-- Integrity check: returns one row per broken link / tampered row.
-- Empty result == chain intact.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION verify_audit_chain()
RETURNS TABLE (audit_id BIGINT, problem TEXT)
LANGUAGE sql
STABLE
AS $$
    SELECT s.id,
           CASE WHEN s.prev_hash <> s.expected_prev
                THEN 'broken link: prev_hash does not match previous row'
                ELSE 'hash mismatch: row content was altered'
           END
      FROM (
            SELECT a.*,
                   COALESCE(lag(a.row_hash) OVER (ORDER BY a.id), repeat('0', 64)) AS expected_prev
              FROM audit_logs a
           ) s
     WHERE s.prev_hash <> s.expected_prev
        OR s.row_hash  <> audit_row_hash(s.prev_hash, s.table_name, s.record_id, s.action,
                                         s.old_data, s.new_data, s.changed_fields,
                                         s.changed_by, s.app_user, s.changed_at, s.txid)
     ORDER BY s.id;
$$;

REVOKE ALL ON audit_logs FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_audit_capture() FROM PUBLIC;

COMMIT;
