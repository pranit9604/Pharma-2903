from datetime import UTC, datetime

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.analytics import TrialGroupSummary, TrialSummaryOut

# One pass over clinical_readings: the CTE pulls typed values out of the JSONB
# document once per row, then a single GROUP BY aggregates per arm.
# Starting from enum_range() means both arms always appear, even with no patients.
TRIAL_SUMMARY_SQL = text("""
WITH reading_metrics AS (
    SELECT r.patient_id,
           (r.vitals ->> 'wbc_count')::numeric             AS wbc,
           (r.vitals ->> 'heart_rate')::numeric            AS heart_rate,
           (r.vitals -> 'bp' ->> 'systolic')::numeric      AS systolic,
           (r.vitals -> 'bp' ->> 'diastolic')::numeric     AS diastolic,
           jsonb_array_length(r.vitals -> 'adverse_events') AS ae_count,
           (SELECT count(*)
              FROM jsonb_array_elements(r.vitals -> 'adverse_events') AS e
             WHERE e @> '{"serious": true}')                AS sae_count
      FROM clinical_readings r
)
SELECT g.trial_group::text                                           AS trial_group,
       count(DISTINCT p.id)                                          AS patients,
       count(m.patient_id)                                           AS readings,
       round(avg(m.wbc), 2)                                          AS avg_wbc_count,
       round(avg(m.heart_rate), 1)                                   AS avg_heart_rate,
       round(avg(m.systolic), 1)                                     AS avg_systolic,
       round(avg(m.diastolic), 1)                                    AS avg_diastolic,
       COALESCE(sum(m.ae_count), 0)                                  AS adverse_events,
       COALESCE(sum(m.sae_count), 0)                                 AS serious_adverse_events,
       count(DISTINCT m.patient_id) FILTER (WHERE m.ae_count > 0)    AS patients_with_adverse_events
  FROM unnest(enum_range(NULL::trial_group)) AS g(trial_group)
  LEFT JOIN patients p
         ON p.trial_group = g.trial_group
        AND (CAST(:site AS varchar) IS NULL OR p.hospital_site = CAST(:site AS varchar))
  LEFT JOIN reading_metrics m ON m.patient_id = p.id
 GROUP BY g.trial_group
 ORDER BY g.trial_group
""")


def _f(v) -> float | None:  # noqa: ANN001
    return float(v) if v is not None else None


async def trial_summary(session: AsyncSession, hospital_site: str | None) -> TrialSummaryOut:
    rows = (await session.execute(TRIAL_SUMMARY_SQL, {"site": hospital_site})).mappings().all()
    groups = [
        TrialGroupSummary(
            trial_group=r["trial_group"],
            patients=r["patients"],
            readings=r["readings"],
            avg_wbc_count=_f(r["avg_wbc_count"]),
            avg_heart_rate=_f(r["avg_heart_rate"]),
            avg_systolic=_f(r["avg_systolic"]),
            avg_diastolic=_f(r["avg_diastolic"]),
            adverse_events=int(r["adverse_events"]),
            serious_adverse_events=int(r["serious_adverse_events"]),
            patients_with_adverse_events=r["patients_with_adverse_events"],
            adverse_events_per_patient=(
                round(int(r["adverse_events"]) / r["patients"], 2) if r["patients"] else None
            ),
        )
        for r in rows
    ]
    return TrialSummaryOut(
        generated_at=datetime.now(UTC),
        hospital_site=hospital_site,
        groups=groups,
        total_patients=sum(g.patients for g in groups),
        total_readings=sum(g.readings for g in groups),
    )
