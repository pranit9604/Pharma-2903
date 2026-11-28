-- =============================================================================
-- 04_seed.sql — Realistic sample data across 3 global sites.
-- Every insert/update below fires the audit trigger, so audit_logs is
-- populated with a genuine trail (INSERTs, status UPDATEs, a data correction,
-- and a recall) for the Audit Log Viewer.
-- =============================================================================
\set ON_ERROR_STOP on
SET client_min_messages = warning;

BEGIN;

SELECT set_config('app.current_user', 'seed-script', true);
SELECT setseed(0.2026);   -- deterministic "random" vitals

-- ---------------------------------------------------------------------------
-- Sites
-- ---------------------------------------------------------------------------
INSERT INTO hospital_sites (site_code, site_name, city, country, timezone) VALUES
    ('IN-PUN-01', 'Pune Clinical Research Centre',          'Pune',     'India',          'Asia/Kolkata'),
    ('US-NYC-01', 'Manhattan Translational Medicine Unit',  'New York', 'United States',  'America/New_York'),
    ('GB-LON-01', 'London Clinical Trials Unit',            'London',   'United Kingdom', 'Europe/London');

-- ---------------------------------------------------------------------------
-- Demo user accounts (DEV/DEMO ONLY). Every account's password is: Demo@2026!
-- Hashes are PBKDF2-SHA256, 600k iterations, with a unique salt per user.
-- ---------------------------------------------------------------------------
INSERT INTO app_users (username, full_name, role, site_code, password_hash) VALUES
    ('dr.kulkarni@pun01', 'Dr. Anjali Kulkarni', 'INVESTIGATOR', 'IN-PUN-01',
     'pbkdf2_sha256$600000$+6a1aCsN6sOgy7Uwps+Z0Q==$S8TcOJi1b5GhhmFj3X4wTbCQlvT8SbIPIwIIFgVuW4M='),
    ('dr.chen@nyc01', 'Dr. Michael Chen', 'INVESTIGATOR', 'US-NYC-01',
     'pbkdf2_sha256$600000$WAvBl8rc6s+HzihUaDHLug==$WFTA3NtB060YCttpZixcEA4UtrPWZcbt30I9ou6aaZg='),
    ('dr.okafor@lon01', 'Dr. Grace Okafor', 'INVESTIGATOR', 'GB-LON-01',
     'pbkdf2_sha256$600000$UnSZUF0bDrvinkhz9KorhA==$4C4WaIB8mKpluMShlkCqpuMJDXmdAnYgRLQm6GLJKBQ='),
    ('qa.release@sponsor', 'Priya Nair', 'QA_MANAGER', NULL,
     'pbkdf2_sha256$600000$xC9KOWPOfPMn42fkftfhgA==$3Qc6B0c11T+deyLSrBnbq0E/EyutPufbwLe0L/WG2q8='),
    ('auditor@regulator', 'Daniel Moore', 'AUDITOR', NULL,
     'pbkdf2_sha256$600000$h774OVl6JLQJLIfUBS+PtQ==$Al2/4UjvUQU4qgSyjcF8w3+gZMqs4+6iPK6+pv9xCgE=');

-- ---------------------------------------------------------------------------
-- Patients: 18 participants, 1:1 randomisation per site
-- ---------------------------------------------------------------------------
INSERT INTO patients (patient_code, hospital_site, trial_group, enrolled_at) VALUES
    ('PT-1001', 'IN-PUN-01', 'ACTIVE_DRUG', '2026-08-03 09:15+05:30'),
    ('PT-1002', 'IN-PUN-01', 'PLACEBO',     '2026-08-03 10:40+05:30'),
    ('PT-1003', 'IN-PUN-01', 'ACTIVE_DRUG', '2026-08-05 11:05+05:30'),
    ('PT-1004', 'IN-PUN-01', 'ACTIVE_DRUG', '2026-08-07 09:30+05:30'),
    ('PT-1005', 'IN-PUN-01', 'PLACEBO',     '2026-08-10 14:20+05:30'),
    ('PT-1006', 'IN-PUN-01', 'PLACEBO',     '2026-08-12 15:10+05:30'),
    ('PT-1007', 'US-NYC-01', 'PLACEBO',     '2026-08-04 08:45-04:00'),
    ('PT-1008', 'US-NYC-01', 'ACTIVE_DRUG', '2026-08-04 13:00-04:00'),
    ('PT-1009', 'US-NYC-01', 'ACTIVE_DRUG', '2026-08-06 10:15-04:00'),
    ('PT-1010', 'US-NYC-01', 'PLACEBO',     '2026-08-11 09:50-04:00'),
    ('PT-1011', 'US-NYC-01', 'ACTIVE_DRUG', '2026-08-13 11:30-04:00'),
    ('PT-1012', 'US-NYC-01', 'PLACEBO',     '2026-08-14 16:05-04:00'),
    ('PT-1013', 'GB-LON-01', 'ACTIVE_DRUG', '2026-08-05 09:00+01:00'),
    ('PT-1014', 'GB-LON-01', 'PLACEBO',     '2026-08-06 10:30+01:00'),
    ('PT-1015', 'GB-LON-01', 'PLACEBO',     '2026-08-08 12:45+01:00'),
    ('PT-1016', 'GB-LON-01', 'ACTIVE_DRUG', '2026-08-12 14:15+01:00'),
    ('PT-1017', 'GB-LON-01', 'ACTIVE_DRUG', '2026-08-15 09:20+01:00'),
    ('PT-1018', 'GB-LON-01', 'PLACEBO',     '2026-08-18 11:00+01:00');

-- ---------------------------------------------------------------------------
-- Clinical readings: 5 weekly visits per patient (90 rows).
-- Active arm modelled with mildly suppressed WBC and more adverse events.
-- ---------------------------------------------------------------------------
INSERT INTO clinical_readings (patient_id, recorded_at, vitals, recorded_by)
SELECT p.id,
       p.enrolled_at + (v.visit * INTERVAL '7 days') + INTERVAL '30 minutes',
       jsonb_build_object(
           'bp', jsonb_build_object(
                     'systolic',  112 + floor(random() * 26)::int,
                     'diastolic',  70 + floor(random() * 16)::int),
           'heart_rate', 60 + floor(random() * 28)::int,
           'wbc_count',  round((CASE p.trial_group WHEN 'ACTIVE_DRUG' THEN 5.6 ELSE 6.9 END
                                + (random() - 0.5) * 2.4)::numeric, 1),
           'adverse_events',
               CASE WHEN random() < CASE p.trial_group WHEN 'ACTIVE_DRUG' THEN 0.30 ELSE 0.10 END
                    THEN jsonb_build_array(jsonb_build_object(
                             'term',     (ARRAY['Nausea','Headache','Fatigue','Dizziness','Rash'])[1 + floor(random() * 5)::int],
                             'severity', CASE WHEN random() < 0.75 THEN 'MILD' ELSE 'MODERATE' END,
                             'serious',  false))
                    ELSE '[]'::jsonb
               END
       ),
       CASE p.hospital_site
           WHEN 'IN-PUN-01' THEN 'dr.kulkarni@pun01'
           WHEN 'US-NYC-01' THEN 'dr.chen@nyc01'
           ELSE                  'dr.okafor@lon01'
       END
  FROM patients p
 CROSS JOIN generate_series(0, 4) AS v(visit);

-- One serious adverse event (SAE) at an unscheduled visit
INSERT INTO clinical_readings (patient_id, recorded_at, vitals, recorded_by)
SELECT id,
       '2026-09-02 18:10+05:30',
       '{"bp": {"systolic": 98, "diastolic": 62},
         "heart_rate": 104,
         "wbc_count": 2.9,
         "adverse_events": [
           {"term": "Neutropenia", "severity": "SEVERE", "serious": true},
           {"term": "Pyrexia",     "severity": "MODERATE", "serious": false}
         ]}'::jsonb,
       'dr.kulkarni@pun01'
  FROM patients WHERE patient_code = 'PT-1004';

-- A source-data correction by an investigator (audited as UPDATE)
SELECT set_config('app.current_user', 'dr.chen@nyc01', true);
UPDATE clinical_readings r
   SET vitals = jsonb_set(r.vitals, '{heart_rate}',
                          to_jsonb((r.vitals ->> 'heart_rate')::int + 6))
  FROM patients p
 WHERE p.id = r.patient_id
   AND p.patient_code = 'PT-1008'
   AND r.recorded_at = p.enrolled_at + INTERVAL '30 minutes';

-- ---------------------------------------------------------------------------
-- Drug batches (all shipped as IN_TRANSIT, then logistics updates below)
-- ---------------------------------------------------------------------------
SELECT set_config('app.current_user', 'supply.chain@depot', true);

INSERT INTO drug_batches
    (batch_number, drug_name, quantity_units, manufacturing_date, expiry_date,
     storage_temp_celsius, hospital_site, status) VALUES
    ('BATCH-2026-P01', 'CTX-417 50mg tablets', 1200, '2026-05-12', '2028-05-11',   4.0, 'IN-PUN-01', 'IN_TRANSIT'),
    ('BATCH-2026-P02', 'Placebo 50mg tablets', 1200, '2026-05-12', '2028-05-11',   4.0, 'IN-PUN-01', 'IN_TRANSIT'),
    ('BATCH-2026-P03', 'CTX-417 50mg tablets',  600, '2026-09-20', '2028-09-19',   5.0, 'IN-PUN-01', 'IN_TRANSIT'),
    ('BATCH-2026-N01', 'CTX-417 50mg tablets', 1500, '2026-05-14', '2028-05-13',   4.0, 'US-NYC-01', 'IN_TRANSIT'),
    ('BATCH-2026-N02', 'Placebo 50mg tablets', 1500, '2026-05-14', '2028-05-13',   4.0, 'US-NYC-01', 'IN_TRANSIT'),
    ('BATCH-2026-N03', 'CTX-417 IV 10mg/mL',    300, '2026-06-02', '2027-06-01', -20.0, 'US-NYC-01', 'IN_TRANSIT'),
    ('BATCH-2026-L01', 'CTX-417 50mg tablets', 1000, '2026-05-18', '2028-05-17',   4.0, 'GB-LON-01', 'IN_TRANSIT'),
    ('BATCH-2026-L02', 'Placebo 50mg tablets', 1000, '2026-05-18', '2028-05-17',   4.0, 'GB-LON-01', 'IN_TRANSIT'),
    ('BATCH-2026-L03', 'CTX-417 IV 10mg/mL',    250, '2026-06-05', '2027-01-15', -20.0, 'GB-LON-01', 'IN_TRANSIT');

-- Deliveries confirmed by site pharmacies
UPDATE drug_batches
   SET status = 'DELIVERED'
 WHERE batch_number IN ('BATCH-2026-P01', 'BATCH-2026-P02',
                        'BATCH-2026-N01', 'BATCH-2026-N02', 'BATCH-2026-N03',
                        'BATCH-2026-L01', 'BATCH-2026-L02');

-- Cold-chain excursion → batch recalled by QA
SELECT set_config('app.current_user', 'qa.release@sponsor', true);
UPDATE drug_batches
   SET status        = 'RECALLED',
       recalled_by   = 'Priya Nair (qa.release@sponsor)',
       recall_reason = 'Cold-chain excursion: logger recorded -8.5 °C for 6h (limit ≤ -15 °C)'
 WHERE batch_number = 'BATCH-2026-L03';

COMMIT;
