#!/bin/sh
# 03_roles.sh — creates the least-privilege login used by the FastAPI backend.
# Reads APP_DB_USER / APP_DB_PASSWORD from the container environment (.env).
#   * Can read/insert/update clinical data, but never DELETE it.
#   * Read-only on audit_logs (rows are written only by the SECURITY DEFINER trigger).
set -e

psql -v ON_ERROR_STOP=1 \
     --username "$POSTGRES_USER" \
     --dbname   "$POSTGRES_DB" \
     -v app_user="$APP_DB_USER" \
     -v app_password="$APP_DB_PASSWORD" \
     -v db_name="$POSTGRES_DB" <<'EOSQL'
CREATE ROLE :"app_user" LOGIN PASSWORD :'app_password';

GRANT CONNECT ON DATABASE :"db_name" TO :"app_user";
GRANT USAGE   ON SCHEMA public       TO :"app_user";

GRANT SELECT                 ON hospital_sites                 TO :"app_user";
GRANT SELECT, INSERT, UPDATE ON patients, clinical_readings,
                                drug_batches                   TO :"app_user";
GRANT SELECT                 ON audit_logs                     TO :"app_user";
-- Login: read accounts, update only the lockout/last-login bookkeeping columns
GRANT SELECT                 ON app_users                      TO :"app_user";
GRANT UPDATE (failed_login_attempts, locked_until, last_login_at)
                             ON app_users                      TO :"app_user";
GRANT EXECUTE ON FUNCTION verify_audit_chain()                 TO :"app_user";
EOSQL

echo "03_roles.sh: created application role '$APP_DB_USER'"
