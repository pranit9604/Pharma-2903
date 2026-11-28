# Clinical Trial & Drug Supply Chain Management (MVP)

React (Vite + Tailwind 4 + Lucide) · FastAPI (SQLAlchemy 2.0 async) · PostgreSQL 16

A trial console with four views:

- **Trial Analytics:** active drug vs placebo arm comparison (WBC, vitals, adverse events, SAEs).
- **Patients & Vitals:** enrol pseudonymised patients and record JSONB vitals with adverse events.
- **Batch & Recall:** inventory across sites, with a recall button that lists the affected sites.
- **Compliance Audit:** a live view of the trigger-written, append-only, hash-chained audit trail.

## Quick start (no Docker)

`devdb/` runs real Postgres compiled to WASM (PGlite) in memory, seeded from the same SQL scripts. Data resets every time it restarts.

You need three terminals, all opened at the project root. Do the one-time install first:

```powershell
npm --prefix devdb install
```

```powershell
npm --prefix frontend install
```

```powershell
cd backend; py -3.12 -m venv .venv; .\.venv\Scripts\pip install -r requirements.txt; Copy-Item .env.example .env
```

Then edit `backend/.env` so it uses the dev database and has a real signing key:

```
DATABASE_URL=postgresql+asyncpg://postgres:postgres@127.0.0.1:55432/postgres?ssl=disable
DB_POOL_SIZE=1
DB_MAX_OVERFLOW=0
JWT_SECRET=<output of: python -c "import secrets; print(secrets.token_urlsafe(48))">
```

**Terminal 1: database (port 55432)**

```powershell
npm --prefix devdb start
```

**Terminal 2: API (port 8000; Swagger docs at http://127.0.0.1:8000/docs)**

```powershell
cd backend; .\.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

**Terminal 3: UI**

```powershell
npm --prefix frontend run dev
```

Open http://127.0.0.1:5173 and sign in with one of the demo accounts below.

## Users, roles and e-signatures

Demo accounts are seeded in `backend/db/init/04_seed.sql`. They all share the password **`Demo@2026!`**, which is for dev/demo only. In development builds, the login page lists them so you can fill in a username with one click.

| Username | Name | Role | Scope |
|---|---|---|---|
| `dr.kulkarni@pun01` | Dr. Anjali Kulkarni | Investigator | Pune only |
| `dr.chen@nyc01` | Dr. Michael Chen | Investigator | New York only |
| `dr.okafor@lon01` | Dr. Grace Okafor | Investigator | London only |
| `qa.release@sponsor` | Priya Nair | QA Manager | All sites |
| `auditor@regulator` | Daniel Moore | Auditor | All sites, read-only |

What each role can do (enforced by the API; the UI only hides what a role can't use):

| | Investigator | QA Manager | Auditor |
|---|:-:|:-:|:-:|
| Trial analytics (aggregate) | ✅ | ✅ | ✅ |
| View patients & readings | Own site | — | All sites |
| Enrol patients / record vitals | Own site | — | — |
| View batch inventory | ✅ | ✅ | ✅ |
| Recall a batch (e-signed) | — | ✅ | — |
| Audit trail & hash-chain check | — | ✅ | ✅ |

**How it works:**

- **Login:** `POST /api/auth/login` returns an HS256 JWT that lasts 8 hours (one shift). The frontend keeps it in `sessionStorage` and signs out automatically when it expires or the API returns 401.
- **Account checked on every request:** the API re-reads the account each time, so deactivating it or changing its role takes effect immediately.
- **Password storage:** passwords are hashed with PBKDF2-SHA256 (600,000 iterations). Lookups for unknown usernames take the same time as real ones, so response time doesn't reveal which usernames exist.
- **Account lockout:** 5 failed logins lock the account for 15 minutes. Failed e-signatures count toward this too.
- **Audit attribution:** each DB transaction runs `set_config('app.current_user', <token subject>, true)`, so the trigger-written audit rows name the signed-in user. `recorded_by` on readings is always the token's user and can't be set in the request body.
- **E-signatures (21 CFR 11.200):** a batch recall requires the QA Manager to re-enter their password. The batch then stores `recalled_by = "Full Name (username)"` alongside the reason and time.

## Running with Docker Postgres (closer to production)

1. Install Docker Desktop and start the database:

   ```powershell
   winget install -e --id Docker.DockerDesktop
   ```

   ```powershell
   Copy-Item .env.example .env
   ```

   Change the passwords in `.env`, then:

   ```powershell
   docker compose up -d
   ```

2. Point `backend/.env` at it, using the restricted `pharma_app` role. Remove the `DB_POOL_SIZE` and `DB_MAX_OVERFLOW` lines so the defaults apply.

   ```
   DATABASE_URL=postgresql+asyncpg://pharma_app:<APP_DB_PASSWORD>@localhost:5432/pharma_ctms
   ```

3. Start the API and UI as above.

To check the database layer:

```powershell
docker exec -it pharma-postgres psql -U pharma_admin -d pharma_ctms -f /opt/pharma/verify.sql
```

Expected: 3 sites, 18 patients, 91 readings, 9 batches, 127 audit rows, three `PASS:` notices and `chain_problems = 0`.

Init scripts only run on an empty volume. To reset after changing the SQL (this wipes all data):

```powershell
docker compose down -v
```

```powershell
docker compose up -d
```

## Directory layout

```
Pharma/
├── docker-compose.yml          # PostgreSQL 16 (+ pgAdmin with --profile tools)
├── .env.example                # Docker DB credentials
├── devdb/                      # no-Docker in-memory Postgres (PGlite) for local dev/demo
│
├── backend/
│   ├── db/
│   │   ├── init/               # 01_schema · 02_audit · 03_roles.sh · 04_seed (source of truth)
│   │   └── verify.sql
│   ├── app/
│   │   ├── main.py             # app, CORS, /api router, /api/health
│   │   ├── core/               # config (pydantic-settings), database (+ audit-user hook), errors
│   │   ├── models/             # SQLAlchemy 2.0 mappings of the SQL schema
│   │   ├── schemas/            # Pydantic v2 request/response models
│   │   ├── services/           # patients, readings, analytics SQL, supply chain/recall, audit
│   │   └── api/                # deps (session, X-User) + routes/
│   ├── tests/                  # optional integration tests (each test rolls back)
│   ├── requirements.txt
│   └── .env.example
│
└── frontend/
    ├── vite.config.ts          # proxies /api → 127.0.0.1:8000
    └── src/
        ├── api/client.ts       # typed fetch client, sends X-User
        ├── components/         # Layout (sidebar, user switcher), ui (Card, KpiCard, badges, Modal…)
        ├── pages/              # AnalyticsDashboard, PatientVitalsEntry, BatchRecallTracker, AuditLogViewer
        ├── hooks/useAsync.ts
        ├── context.tsx         # sites + acting user
        └── types.ts            # mirrors the Pydantic response models
```

## API

Every endpoint except `health` and `login` needs an `Authorization: Bearer <token>` header. In Swagger, use the **Authorize** button.

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/health` | public | DB connectivity |
| POST | `/api/auth/login` | public | `{username, password}` → `{access_token, expires_in, user}` |
| GET | `/api/auth/me` | any | The signed-in user |
| GET | `/api/sites` | any | Hospital sites |
| GET | `/api/patients?hospital_site=&trial_group=` | INV, AUD | Investigators only see their own site |
| POST | `/api/patients` | INV | Own site only. `patient_code` is optional (auto-assigned if omitted) |
| POST | `/api/readings` | INV | Own-site patients only. Vitals are validated, then stored as JSONB |
| GET | `/api/readings?patient_code=` | INV, AUD | Newest first, site-scoped |
| GET | `/api/analytics/trial-summary?hospital_site=` | any | One-pass CTE over JSONB, grouped by arm |
| GET | `/api/supply-chain/batches?hospital_site=&status=` | any | Includes `days_to_expiry` |
| PATCH | `/api/supply-chain/batches/{batch_number}/recall` | QA | `{reason, password}`. E-signed and row-locked. Returns the affected sites. 409 if already recalled |
| GET | `/api/audit-logs?table_name=&action=&after_id=&before_id=` | QA, AUD | Poll with `after_id` to get only new rows |
| GET | `/api/audit-logs/verify` | QA, AUD | Runs `verify_audit_chain()` |

Responses: 401 means the token is missing, invalid or expired. 403 means the wrong role, the wrong site or a failed e-signature.

**Errors:**

- Pydantic validation failures return 422.
- Database rule violations are mapped to clean responses: unique → 409, foreign key and CHECK → 422, privilege → 403.
- Domain errors return 404 or 409.

## Data model and compliance features

| Table | Notes |
|---|---|
| `hospital_sites` | `IN-PUN-01` Pune, `US-NYC-01` New York, `GB-LON-01` London |
| `patients` | UUID PK, pseudonymised `patient_code`, `trial_group` enum |
| `clinical_readings` | `vitals` JSONB. A CHECK constraint enforces its shape; GIN index |
| `drug_batches` | `status` enum. `RECALLED` is final and needs a reason; `recalled_at` is set automatically |
| `audit_logs` | Trigger-written only. UPDATE, DELETE and TRUNCATE are blocked. Each row has a SHA-256 hash linked to the previous row |

`vitals` shape:

```json
{
  "bp": { "systolic": 120, "diastolic": 80 },
  "heart_rate": 72,
  "wbc_count": 6.4,
  "adverse_events": [{ "term": "Nausea", "severity": "MILD", "serious": false }]
}
```

## Optional: integration tests

The 14 API tests cover auth, lockout, the role matrix, site scoping, e-signed recalls and audit attribution. Each test is rolled back, so the data is left unchanged.

devdb is a single Postgres session, so give the tests their own instance on a second port. Don't share the one the running app uses. In one terminal:

```powershell
$env:DEVDB_PORT='55433'; npm --prefix devdb start
```

In another:

```powershell
cd backend; $env:TEST_DATABASE_URL='postgresql+asyncpg://postgres:postgres@127.0.0.1:55433/postgres?ssl=disable'; .\.venv\Scripts\python -m pytest -q
```

## Troubleshooting

- **The UI shows "API unreachable":** check that uvicorn is running on port 8000.
- **Port 5432 is already in use (Docker):** set `POSTGRES_PORT=5433` in `.env`.
- **`03_roles.sh` fails with `$'\r': command not found`:** the file has CRLF line endings. Convert it to LF, then reset the database.
- **The devdb data disappeared:** this is expected, because devdb is in-memory and reseeds on every start.
- **"Account locked":** wait 15 minutes, or restart devdb, which reseeds the accounts.
- **You're signed out right away:** check that `JWT_SECRET` didn't change while the API was running. Tokens signed with the old key become invalid.
