import pytest
from httpx import AsyncClient

from tests.conftest import DEMO_PASSWORD, auth

pytestmark = pytest.mark.asyncio(loop_scope="session")

DOC = auth("dr.chen@nyc01")          # Investigator, US-NYC-01
QA = auth("qa.release@sponsor")      # QA Manager
AUD = auth("auditor@regulator")      # Auditor (read-only)

VITALS = {
    "bp": {"systolic": 124, "diastolic": 81},
    "heart_rate": 74,
    "wbc_count": 5.9,
    "adverse_events": [{"term": "Headache", "severity": "MILD", "serious": False}],
}


async def latest_audit(client: AsyncClient, **params) -> dict:
    r = await client.get("/api/audit-logs", params={"limit": 1, **params}, headers=AUD)
    assert r.status_code == 200
    return r.json()["items"][0]


# ----------------------------------------------------------------------- auth
async def test_health_is_public(client: AsyncClient):
    r = await client.get("/api/health")
    assert r.status_code == 200 and r.json()["database"] == "up"


async def test_login_and_me(client: AsyncClient):
    r = await client.post("/api/auth/login", json={"username": "dr.chen@nyc01", "password": DEMO_PASSWORD})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["user"] == {"username": "dr.chen@nyc01", "full_name": "Dr. Michael Chen",
                            "role": "INVESTIGATOR", "site_code": "US-NYC-01"}
    me = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.json()["username"] == "dr.chen@nyc01"


async def test_login_failures_and_lockout(client: AsyncClient):
    r = await client.post("/api/auth/login", json={"username": "nobody@x", "password": "x"})
    assert r.status_code == 401
    for _ in range(5):
        r = await client.post("/api/auth/login", json={"username": "dr.okafor@lon01", "password": "wrong"})
        assert r.status_code == 401
    r = await client.post("/api/auth/login", json={"username": "dr.okafor@lon01", "password": DEMO_PASSWORD})
    assert r.status_code == 401 and "locked" in r.json()["detail"]


async def test_requires_valid_token(client: AsyncClient):
    assert (await client.get("/api/patients")).status_code == 401
    r = await client.get("/api/patients", headers={"Authorization": "Bearer not.a.jwt"})
    assert r.status_code == 401


async def test_role_matrix(client: AsyncClient):
    assert (await client.get("/api/audit-logs", headers=DOC)).status_code == 403
    assert (await client.get("/api/patients", headers=QA)).status_code == 403
    assert (await client.post("/api/patients", json={"hospital_site": "US-NYC-01", "trial_group": "PLACEBO"},
                              headers=AUD)).status_code == 403
    r = await client.patch("/api/supply-chain/batches/BATCH-2026-N01/recall",
                           json={"reason": "Investigators cannot recall", "password": DEMO_PASSWORD}, headers=DOC)
    assert r.status_code == 403
    for h in (DOC, QA, AUD):
        assert (await client.get("/api/analytics/trial-summary", headers=h)).status_code == 200


# ------------------------------------------------------------------- patients
async def test_investigator_is_site_scoped(client: AsyncClient):
    r = await client.get("/api/patients", headers=DOC)
    assert r.json()["total"] == 6
    assert {p["hospital_site"] for p in r.json()["items"]} == {"US-NYC-01"}
    assert (await client.get("/api/patients", params={"hospital_site": "IN-PUN-01"}, headers=DOC)).status_code == 403
    r = await client.post("/api/patients", json={"hospital_site": "GB-LON-01", "trial_group": "PLACEBO"}, headers=DOC)
    assert r.status_code == 403


async def test_auditor_sees_all_sites_with_filters(client: AsyncClient):
    r = await client.get("/api/patients", headers=AUD)
    assert r.json()["total"] == 18
    r = await client.get("/api/patients", params={"hospital_site": "IN-PUN-01", "trial_group": "PLACEBO"}, headers=AUD)
    assert r.json()["total"] == 3


async def test_create_patient_autogenerates_code_and_is_audited(client: AsyncClient):
    r = await client.post("/api/patients", json={"hospital_site": "US-NYC-01", "trial_group": "ACTIVE_DRUG"}, headers=DOC)
    assert r.status_code == 201, r.text
    patient = r.json()
    assert patient["patient_code"] == "PT-1019"

    audit = await latest_audit(client, table_name="patients")
    assert audit["action"] == "INSERT" and audit["record_id"] == patient["id"]
    assert audit["app_user"] == "dr.chen@nyc01"


async def test_create_patient_errors(client: AsyncClient):
    r = await client.post("/api/patients",
                          json={"patient_code": "PT-1007", "hospital_site": "US-NYC-01", "trial_group": "PLACEBO"}, headers=DOC)
    assert r.status_code == 409
    r = await client.post("/api/patients",
                          json={"patient_code": "P-1", "hospital_site": "US-NYC-01", "trial_group": "PLACEBO"}, headers=DOC)
    assert r.status_code == 422


# ------------------------------------------------------------------- readings
async def test_create_reading_uses_token_identity(client: AsyncClient):
    r = await client.post("/api/readings", json={"patient_code": "PT-1008", "vitals": VITALS}, headers=DOC)
    assert r.status_code == 201, r.text
    reading = r.json()
    assert reading["vitals"] == VITALS
    assert reading["recorded_by"] == "dr.chen@nyc01"

    audit = await latest_audit(client, table_name="clinical_readings")
    assert audit["record_id"] == reading["id"] and audit["app_user"] == "dr.chen@nyc01"

    # recorded_by can't be spoofed through the body
    r = await client.post("/api/readings",
                          json={"patient_code": "PT-1008", "vitals": VITALS, "recorded_by": "someone@else"}, headers=DOC)
    assert r.status_code == 422


async def test_reading_validation_and_site_scope(client: AsyncClient):
    bad_bp = {**VITALS, "bp": {"systolic": 70, "diastolic": 90}}
    assert (await client.post("/api/readings", json={"patient_code": "PT-1008", "vitals": bad_bp}, headers=DOC)).status_code == 422
    assert (await client.post("/api/readings", json={"patient_code": "PT-9999", "vitals": VITALS}, headers=DOC)).status_code == 404
    assert (await client.post("/api/readings", json={"patient_code": "PT-1001", "vitals": VITALS}, headers=DOC)).status_code == 403
    r = await client.post("/api/readings", json={
        "patient_code": "PT-1008", "recorded_at": "2026-01-01T00:00:00Z", "vitals": VITALS}, headers=DOC)
    assert r.status_code == 422 and "enrolment" in r.json()["detail"]


# ------------------------------------------------------------------ analytics
async def test_trial_summary(client: AsyncClient):
    body = (await client.get("/api/analytics/trial-summary", headers=AUD)).json()
    groups = {g["trial_group"]: g for g in body["groups"]}
    assert groups["ACTIVE_DRUG"]["patients"] == 9 and groups["PLACEBO"]["patients"] == 9
    assert body["total_readings"] == 91
    assert groups["ACTIVE_DRUG"]["avg_wbc_count"] < groups["PLACEBO"]["avg_wbc_count"]
    assert groups["ACTIVE_DRUG"]["serious_adverse_events"] == 1

    r = await client.get("/api/analytics/trial-summary", params={"hospital_site": "XX-NON-01"}, headers=AUD)
    assert all(g["patients"] == 0 for g in r.json()["groups"])


# --------------------------------------------------------------- supply chain
async def test_recall_requires_e_signature(client: AsyncClient):
    url = "/api/supply-chain/batches/BATCH-2026-N03/recall"
    r = await client.patch(url, json={"reason": "Particulate matter found in vials", "password": "wrong"}, headers=QA)
    assert r.status_code == 403 and "signature" in r.json()["detail"]

    r = await client.patch(url, json={"reason": "Particulate matter found in vials", "password": DEMO_PASSWORD}, headers=QA)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["batch"]["status"] == "RECALLED"
    assert body["batch"]["recalled_by"] == "Priya Nair (qa.release@sponsor)"
    assert [s["site_code"] for s in body["affected_sites"]] == ["US-NYC-01"]

    audit = await latest_audit(client, table_name="drug_batches", record_id="BATCH-2026-N03")
    assert audit["new_data"]["status"] == "RECALLED" and audit["app_user"] == "qa.release@sponsor"

    r = await client.patch(url, json={"reason": "Second attempt should be rejected", "password": DEMO_PASSWORD}, headers=QA)
    assert r.status_code == 409


# ---------------------------------------------------------------------- audit
async def test_audit_polling_and_chain(client: AsyncClient):
    first = (await client.get("/api/audit-logs", params={"limit": 5}, headers=QA)).json()
    assert len(first["items"]) == 5
    assert (await client.get("/api/audit-logs", params={"after_id": first["latest_id"]}, headers=QA)).json()["items"] == []

    await client.post("/api/patients", json={"hospital_site": "US-NYC-01", "trial_group": "PLACEBO"}, headers=DOC)
    new = (await client.get("/api/audit-logs", params={"after_id": first["latest_id"]}, headers=QA)).json()
    assert len(new["items"]) == 1

    chain = (await client.get("/api/audit-logs/verify", headers=AUD)).json()
    assert chain["intact"] is True
