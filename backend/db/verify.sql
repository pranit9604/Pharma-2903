-- =============================================================================
-- verify.sql — smoke test for the database layer. Safe to run repeatedly.
--   docker exec -it pharma-postgres psql -U pharma_admin -d pharma_ctms -f /opt/pharma/verify.sql
-- =============================================================================
\pset pager off
\set ON_ERROR_STOP on

\echo '\n== 1. Tables =='
SELECT table_name
  FROM information_schema.tables
 WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
 ORDER BY table_name;

\echo '\n== 2. Row counts =='
SELECT 'hospital_sites'    AS table_name, count(*) FROM hospital_sites    UNION ALL
SELECT 'patients',                        count(*) FROM patients          UNION ALL
SELECT 'clinical_readings',               count(*) FROM clinical_readings UNION ALL
SELECT 'drug_batches',                    count(*) FROM drug_batches      UNION ALL
SELECT 'audit_logs',                      count(*) FROM audit_logs;

\echo '\n== 3. Audit triggers =='
SELECT event_object_table AS table_name,
       trigger_name,
       action_timing,
       string_agg(event_manipulation, ', ' ORDER BY event_manipulation) AS events
  FROM information_schema.triggers
 WHERE trigger_schema = 'public'
 GROUP BY 1, 2, 3
 ORDER BY 1, 2;

\echo '\n== 4. Trial summary (preview of GET /api/analytics/trial-summary) =='
SELECT p.trial_group,
       count(DISTINCT p.id)                                            AS patients,
       count(r.id)                                                     AS readings,
       round(avg((r.vitals ->> 'wbc_count')::numeric), 2)              AS avg_wbc_count,
       COALESCE(sum(jsonb_array_length(r.vitals -> 'adverse_events')), 0) AS adverse_events,
       count(*) FILTER (WHERE r.vitals @> '{"adverse_events":[{"serious":true}]}') AS readings_with_sae
  FROM patients p
  LEFT JOIN clinical_readings r ON r.patient_id = p.id
 GROUP BY p.trial_group
 ORDER BY p.trial_group;

\echo '\n== 5. Batches by site =='
SELECT hospital_site, batch_number, drug_name, status, expiry_date, recall_reason
  FROM drug_batches
 ORDER BY hospital_site, batch_number;

\echo '\n== 6. Latest audit entries =='
SELECT id, changed_at, table_name, record_id, action, changed_fields, app_user
  FROM audit_logs
 ORDER BY id DESC
 LIMIT 8;

\echo '\n== 7. Immutability test (expect PASS notices) =='
DO $$
BEGIN
    BEGIN
        UPDATE audit_logs SET app_user = 'tamper' WHERE id = (SELECT min(id) FROM audit_logs);
        RAISE EXCEPTION 'FAIL: audit_logs UPDATE was allowed';
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'PASS: UPDATE blocked -> %', SQLERRM;
    END;
    BEGIN
        DELETE FROM audit_logs WHERE id = (SELECT min(id) FROM audit_logs);
        RAISE EXCEPTION 'FAIL: audit_logs DELETE was allowed';
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'PASS: DELETE blocked -> %', SQLERRM;
    END;
    BEGIN
        UPDATE drug_batches SET status = 'DELIVERED' WHERE batch_number = 'BATCH-2026-L03';
        RAISE EXCEPTION 'FAIL: un-recalling a batch was allowed';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: RECALLED is terminal -> %', SQLERRM;
    END;
END;
$$;

\echo '\n== 8. Hash-chain integrity (expect 0 problems) =='
SELECT count(*) AS chain_problems FROM verify_audit_chain();

\echo '\n== 9. Application role privileges =='
SELECT grantee, table_name, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
  FROM information_schema.role_table_grants
 WHERE grantee = 'pharma_app'
 GROUP BY grantee, table_name
 ORDER BY table_name;
