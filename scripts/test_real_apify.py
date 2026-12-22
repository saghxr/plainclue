"""Real-account integration test for the full Plainclue pipeline.

Exercises the EXACT production path (POST /api/v1/jobs -> planner -> Apify
`compass/crawler-google-places` -> normalize -> filter -> verify -> score ->
CSV/XLSX delivery) against the user's real Apify account.

Design decisions (per task instructions):
  * Planner: RULE-BASED (deterministic parsing of the query, no OpenAI call).
    MOCK_LLM is forced on and the report labels the planner as rule-based.
  * Apify: REAL account only. MOCK_APIFY=1 is refused. The Apify token is
    read from the APIFY_TOKEN environment variable, is never printed, never
    written to the report, and is scrubbed from any error text.
  * Attempted even when the sandbox egress is known to block api.apify.com:
    the failure, refund, and diagnostics are recorded exactly.

Usage:
    APIFY_TOKEN=apify_api_... python scripts/test_real_apify.py
    APIFY_TOKEN=... python scripts/test_real_apify.py --json report.json
    APIFY_TOKEN=... python scripts/test_real_apify.py --no-attempt  # checks only

Exit codes: 0 = report written (job outcome inside), 1 = harness error.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import time
from pathlib import Path
from typing import Any

# --- environment guards BEFORE any app import (settings read env lazily) ---
os.environ["MOCK_LLM"] = "1"  # rule-based planning, no OpenAI dependency
Path("data").mkdir(parents=True, exist_ok=True)  # sqlite needs the directory
os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///./data/real_test.db")
if os.environ.get("MOCK_APIFY", "").strip().lower() in {"1", "true", "yes"}:
    sys.exit("REFUSED: MOCK_APIFY is set. This harness requires the real Apify account.")

QUERY = (
    "Find 30 bakeries in Lahore, Pakistan that do not have a website. "
    "Return business name, phone number, Google rating, address, and "
    "Google Maps URL."
)

def _scrub(text: str) -> str:
    """Remove credentials from any text that will be printed or persisted."""
    token = os.environ.get("APIFY_TOKEN", "")
    for secret in (token, os.environ.get("OPENAI_API_KEY", "")):
        if secret and len(secret) >= 6:
            text = text.replace(secret, "***")
    return text


def _print(msg: str) -> None:
    print(_scrub(msg), flush=True)


async def _diagnose_direct_call() -> dict[str, Any]:
    """Direct probe of api.apify.com (same host/token as the pipeline uses).

    Records the exact network failure without ever printing the token.
    """
    import httpx

    token = os.environ.get("APIFY_TOKEN", "")
    probe: dict[str, Any] = {
        "target": "https://api.apify.com/v2/acts/compass~crawler-google-places/runs",
        "token_present": bool(token),
    }
    try:
        async with httpx.AsyncClient(timeout=8.0) as hc:
            resp = await hc.post(
                "https://api.apify.com/v2/acts/compass~crawler-google-places/runs",
                params={"token": token},
                json={"searchStringsArray": ["__connectivity_probe__"]},
            )
            probe["http_status"] = resp.status_code
            probe["reachable"] = True
    except Exception as exc:  # noqa: BLE001 — diagnostics must not crash
        probe["reachable"] = False
        probe["error_class"] = type(exc).__name__
        probe["error"] = _scrub(str(exc))[:500]
    return probe


async def run() -> int:  # noqa: C901 — a linear report script, kept flat on purpose
    token = os.environ.get("APIFY_TOKEN", "").strip()
    if not token:
        _print("ERROR: APIFY_TOKEN is not set (env var only; never hardcoded).")
        return 1

    report: dict[str, Any] = {
        "query": QUERY,
        "planner": {
            "mode": "rule-based (MOCK_LLM=1)",
            "note": (
                "Deterministic query parsing; no OpenAI call and no OpenAI key "
                "required, per test instructions."
            ),
        },
        "apify": {"mode": "REAL account (MOCK_APIFY off)", "actor": None},
        "pipeline": {},
        "diagnostics": {},
        "errors": [],
    }

    from fastapi.testclient import TestClient  # noqa: E402 — after env guards

    from app.api import jobs as jobs_api  # noqa: E402
    from app.db import Base, init_db  # noqa: E402
    from app.main import create_app  # noqa: E402
    from app.worker import tasks as worker_tasks  # noqa: E402

    # the harness runs the worker in-process (no Redis needed): skip the queue
    async def _enqueue_local(*_args, **_kwargs) -> bool:
        return True

    jobs_api.enqueue_run_lead_job = _enqueue_local

    # create tables (production does this via `alembic upgrade head`)
    engine = init_db()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    app = create_app()
    with TestClient(app) as client:
        # -- auth: register a fresh harness user (100 credits) --------------
        email = f"realtest-{int(time.time())}@harness.plainclue.app"
        reg = client.post(
            "/api/v1/auth/register",
            json={"email": email, "password": "RealTest!2345", "name": "Real Test"},
        )
        if reg.status_code != 200:
            report["errors"].append(f"register -> {reg.status_code}: {reg.text}")
            _print(report["errors"][-1])
            return 1
        creds = reg.json()
        token_hdr = {"Authorization": f"Bearer {creds['access_token']}"}
        credits_before = creds["user"]["credits"]
        _print(f"registered harness user {email} (credits={credits_before})")

        # -- plan (rule-based path) ------------------------------------------
        plan = await worker_tasks.plan_query(QUERY, worker_tasks.get_settings())
        report["pipeline"]["plan"] = json.loads(plan.model_dump_json())
        _print(f"plan: {plan.model_dump()}")

        # -- submit via the real spec endpoint --------------------------------
        sub = client.post("/api/v1/jobs", json={"query": QUERY}, headers=token_hdr)
        if sub.status_code != 202:
            report["errors"].append(f"POST /jobs -> {sub.status_code}: {sub.text}")
            _print(report["errors"][-1])
            return 1
        job_id = str(sub.json()["id"])
        _print(f"job submitted: {job_id}")

        # -- run the worker entrypoint in-process ----------------------------
        try:
            await worker_tasks.run_lead_job({}, job_id)
        except Exception as exc:  # noqa: BLE001 — captured into the report
            report["errors"].append(f"run_lead_job raised: {_scrub(str(exc))}")
            _print(report["errors"][-1])

        job_resp = client.get(f"/api/v1/jobs/{job_id}", headers=token_hdr)
        if job_resp.status_code != 200:
            report["errors"].append(f"GET /jobs -> {job_resp.status_code}: {job_resp.text}")
        job = job_resp.json()
        report["pipeline"]["job"] = {
            k: job.get(k)
            for k in (
                "id",
                "status",
                "stage",
                "progress",
                "cost_credits",
                "stats",
                "error",
                "output_dir",
            )
        }

        # -- credits hold/refund check ---------------------------------------
        me = client.get("/api/v1/me", headers=token_hdr).json()
        credits_after = me["credits"]
        held = job.get("cost_credits") or 0
        spent_expected = held if job.get("status") == "succeeded" else 0
        report["pipeline"]["credits"] = {
            "before": credits_before,
            "after": credits_after,
            "held": held,
            "expected_after": credits_before - spent_expected,
            "balanced": credits_after == credits_before - spent_expected,
        }
        _print(
            f"credits before={credits_before} after={credits_after} "
            f"(held={held}, status={job.get('status')}, "
            f"balanced={report['pipeline']['credits']['balanced']})"
        )

        # -- leads + delivery -------------------------------------------------
        if job.get("status") == "succeeded":
            leads_resp = client.get(
                f"/api/v1/jobs/{job_id}/leads", headers=token_hdr
            )
            leads_resp.raise_for_status()
            leads = leads_resp.json()
            report["pipeline"]["leads_returned"] = len(leads)
            report["pipeline"]["leads_sample"] = [
                {
                    "name": lead.get("name"),
                    "phone": lead.get("phone"),
                    "rating": lead.get("rating"),
                    "reviews": lead.get("reviews"),
                    "city": lead.get("city"),
                    "website": lead.get("website"),
                    "email": lead.get("email"),
                    "score": lead.get("score"),
                    "address": (lead.get("data") or {}).get("address"),
                    "maps_url": (lead.get("data") or {}).get("url"),
                }
                for lead in leads[:3]
            ]
            dl = client.get(
                f"/api/v1/jobs/{job_id}/download?format=csv", headers=token_hdr
            )
            report["pipeline"]["csv_download"] = {
                "status": dl.status_code,
                "bytes": len(dl.content),
            }
            _print(f"CSV download: {dl.status_code}, {len(dl.content)} bytes")

        # -- Apify metadata (run id, dataset, status, cost) -------------------
        stats = job.get("stats") or {}
        if "apify" in stats:
            report["apify"] = {**report["apify"], **stats["apify"]}

        # -- failure diagnostics ---------------------------------------------
        if job.get("status") == "failed":
            report["diagnostics"]["job_error"] = _scrub(job.get("error") or "")
            _print(f"JOB FAILED (documented): {report['diagnostics']['job_error']}")
            probe = await _diagnose_direct_call()
            report["diagnostics"]["direct_apify_probe"] = probe
            _print(f"direct probe: {json.dumps(probe)}")

    # -- required task-10 report --------------------------------------------
    st = report["pipeline"].get("job", {}).get("stats") or {}
    apify_cost = report["apify"].get("cost") or {}
    summary = {
        "businesses_discovered": st.get("scraped"),
        "qualified_leads": st.get("qualified"),
        "leads_without_website": st.get("without_website"),
        "records_with_phone": st.get("with_phone"),
        "records_with_email": st.get("with_email"),
        "duplicates_removed": st.get("dedupe_removed"),
        "apify_run_id": report["apify"].get("run_id"),
        "apify_dataset_id": report["apify"].get("dataset_id"),
        "apify_status": report["apify"].get("status"),
        "apify_cost": apify_cost,
        "job_status": report["pipeline"].get("job", {}).get("status"),
        "errors": report["errors"] + (
            [report["diagnostics"]["job_error"]]
            if report["diagnostics"].get("job_error")
            else []
        ),
    }
    report["summary"] = summary

    _print("")
    _print("=== REQUIRED REPORT (task 10) ===")
    _print(json.dumps(summary, indent=2))

    out = Path(os.environ.get("PLAINCLUE_REPORT", "data/real_apify_report.json"))
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(_scrub(json.dumps(report, indent=2, default=str)))
    _print(f"full report written to {out}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", dest="json_path", help="report output path")
    parser.add_argument(
        "--no-attempt",
        action="store_true",
        help="skip the run (credential/config check only)",
    )
    args = parser.parse_args()
    if args.json_path:
        os.environ["PLAINCLUE_REPORT"] = args.json_path

    token = os.environ.get("APIFY_TOKEN", "").strip()
    _print(f"APIFY_TOKEN present: {'yes' if token else 'NO'}")
    _print("Planner: rule-based (MOCK_LLM=1), no OpenAI key required")
    if args.no_attempt:
        _print("--no-attempt: exiting after config check")
        return 0
    return asyncio.run(run())


if __name__ == "__main__":
    sys.exit(main())
