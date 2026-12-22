"""End-to-end pipeline on MOCK_LLM + MOCK_APIFY.

Runs the real `run_lead_job` orchestration in-process (no Redis in the test
sandbox): create job -> 6 stages -> succeeded -> leads -> xlsx/csv download.
"""
from __future__ import annotations

import pytest

from app.db import dispose_engine
from app.services import deliver
from app.worker.tasks import run_lead_job


@pytest.fixture
def outputs_root(tmp_path, monkeypatch):
    root = tmp_path / "outputs"
    monkeypatch.setattr(deliver, "OUTPUT_ROOT", str(root))
    return root


async def test_full_pipeline_mock(client, outputs_root):
    r = await client.post(
        "/api/v1/auth/register",
        json={"email": "e2e@example.com", "password": "supersecret", "name": "E"},
    )
    assert r.status_code == 200, r.text
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}

    r = await client.post(
        "/api/v1/jobs", json={"query": "30 bakeries in Lahore"}, headers=headers
    )
    assert r.status_code == 202, r.text
    job_id = r.json()["id"]
    assert r.json()["status"] == "queued"

    # run the worker task in-process; reset any stale global engine first
    await dispose_engine()
    try:
        await run_lead_job({}, job_id)
    finally:
        await dispose_engine()

    # status: succeeded with stage stats
    r = await client.get(f"/api/v1/jobs/{job_id}", headers=headers)
    body = r.json()
    assert body["status"] == "succeeded", body
    assert body["progress"] == 100
    assert body["stats"]["scraped"] == 25
    assert body["stats"]["after_filter"] == 25
    assert body["stats"]["qualified"] == 25
    assert body["finished_at"] is not None

    # leads: 25, ordered by score DESC
    r = await client.get(f"/api/v1/jobs/{job_id}/leads?limit=50", headers=headers)
    assert r.status_code == 200
    leads = r.json()
    assert len(leads) == 25
    scores = [float(x["score"]) for x in leads]
    assert scores == sorted(scores, reverse=True)  # API contract: score DESC
    assert all(x["data"] for x in leads)
    # positions form a contiguous 1..N ranking (delivery order per plan.sort)
    assert sorted(x["position"] for x in leads) == list(range(1, 26))

    # downloads
    r = await client.get(f"/api/v1/jobs/{job_id}/download?format=xlsx", headers=headers)
    assert r.status_code == 200, r.text
    assert r.content[:2] == b"PK"  # xlsx is a zip container

    r = await client.get(f"/api/v1/jobs/{job_id}/download?format=csv", headers=headers)
    assert r.status_code == 200
    assert b"position,name,phone,email" in r.content

    # credits were held, not refunded (job succeeded)
    me = await client.get("/api/v1/me", headers=headers)
    assert me.json()["credits"] == 70  # 100 - min(30, 200)

    # outputs written under the (monkeypatched) root
    assert (outputs_root / job_id / "leads.xlsx").exists()
    assert (outputs_root / job_id / "leads.csv").exists()


async def test_pipeline_m3_verify_query(client, outputs_root):
    """Spec M3 query: '20 electricians in Dallas TX with 4.3+ rating and 25+ reviews'."""
    r = await client.post(
        "/api/v1/auth/register",
        json={"email": "m3@example.com", "password": "supersecret", "name": "M"},
    )
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}

    r = await client.post(
        "/api/v1/jobs",
        json={"query": "20 electricians in Dallas TX with 4.3+ rating and 25+ reviews"},
        headers=headers,
    )
    assert r.status_code == 202, r.text
    job_id = r.json()["id"]

    await dispose_engine()
    try:
        await run_lead_job({}, job_id)
    finally:
        await dispose_engine()

    r = await client.get(f"/api/v1/jobs/{job_id}", headers=headers)
    body = r.json()
    assert body["status"] == "succeeded", body

    # plan captured the quality constraints from natural language
    plan = body["query_plan"]
    assert plan["count"] == 20
    assert plan["filters"]["min_rating"] == 4.3
    assert plan["filters"]["min_reviews"] == 25

    # every delivered lead satisfies the exact thresholds
    r = await client.get(f"/api/v1/jobs/{job_id}/leads", headers=headers)
    leads = r.json()
    assert leads, "pipeline should keep qualifying mock leads"
    assert all(float(x["rating"]) >= 4.3 for x in leads)
    assert all(x["reviews"] >= 25 for x in leads)
    assert len(leads) <= 20


async def test_pipeline_no_website_query(client, outputs_root):
    """DoD-style query: no_website plan filters mock places correctly."""
    r = await client.post(
        "/api/v1/auth/register",
        json={"email": "noweb@example.com", "password": "supersecret", "name": "N"},
    )
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}

    r = await client.post(
        "/api/v1/jobs",
        json={"query": "10 real estate businesses in Lahore without website"},
        headers=headers,
    )
    assert r.status_code == 202, r.text
    job_id = r.json()["id"]

    await dispose_engine()
    try:
        await run_lead_job({}, job_id)
    finally:
        await dispose_engine()

    r = await client.get(f"/api/v1/jobs/{job_id}", headers=headers)
    body = r.json()
    assert body["status"] == "succeeded", body
    # mock honours no_website -> all 25 places lack a website
    assert body["stats"]["scraped"] == 25
    # count=10 caps the final list
    assert body["stats"]["qualified"] == 10

    r = await client.get(f"/api/v1/jobs/{job_id}/leads", headers=headers)
    leads = r.json()
    assert len(leads) == 10
    assert all(not x["website"] for x in leads)


async def test_lead_exposes_address_and_maps_url(client, outputs_root):
    """Lead API exposes address + Google Maps URL (spec-required fields)."""
    r = await client.post(
        "/api/v1/auth/register",
        json={"email": "geo@example.com", "password": "supersecret", "name": "G"},
    )
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}
    r = await client.post(
        "/api/v1/jobs", json={"query": "5 cafes in Lahore"}, headers=headers
    )
    job_id = r.json()["id"]

    await dispose_engine()
    try:
        await run_lead_job({}, job_id)
    finally:
        await dispose_engine()

    r = await client.get(f"/api/v1/jobs/{job_id}/leads", headers=headers)
    leads = r.json()
    assert leads
    first = leads[0]
    assert first["address"]  # street address from the raw place record
    assert first["google_listing_url"].startswith("https://www.google.com/maps/")


async def test_rerun_of_terminal_job_is_idempotent(client, outputs_root):
    """ARQ redelivery after success must not duplicate leads or reset state."""
    r = await client.post(
        "/api/v1/auth/register",
        json={"email": "idem@example.com", "password": "supersecret", "name": "I"},
    )
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}
    r = await client.post(
        "/api/v1/jobs", json={"query": "5 cafes in Lahore"}, headers=headers
    )
    job_id = r.json()["id"]

    await dispose_engine()
    try:
        await run_lead_job({}, job_id)
        n_first = len(
            (await client.get(f"/api/v1/jobs/{job_id}/leads", headers=headers)).json()
        )
        await run_lead_job({}, job_id)  # redelivery — must be a no-op
    finally:
        await dispose_engine()

    r = await client.get(f"/api/v1/jobs/{job_id}/leads", headers=headers)
    assert len(r.json()) == n_first
    detail = await client.get(f"/api/v1/jobs/{job_id}", headers=headers)
    assert detail.json()["status"] == "succeeded"
