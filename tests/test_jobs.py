"""Job API: create/list/get/leads/download, ownership 404s, credit hold, 402."""
from __future__ import annotations

import uuid

from sqlalchemy import select

from app.config import get_settings
from app.db import dispose_engine, get_sessionmaker, init_db
from app.models import CreditLedger, Job


async def _register(client, email: str) -> dict[str, str]:
    r = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "supersecret", "name": "T"},
    )
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _make_session():
    """Bind a session to the fixture DB (resets any stale global engine)."""
    await dispose_engine()
    init_db(get_settings())
    return get_sessionmaker()()


async def test_create_job_holds_credits(client):
    headers = await _register(client, "hold@example.com")
    r = await client.post(
        "/api/v1/jobs", json={"query": "30 bakeries in Lahore"}, headers=headers
    )
    assert r.status_code == 202, r.text
    body = r.json()
    assert body["status"] == "queued"
    assert body["id"]

    # cost = min(30, 200) held up-front
    me = await client.get("/api/v1/me", headers=headers)
    assert me.json()["credits"] == 70

    detail = await client.get(f"/api/v1/jobs/{body['id']}", headers=headers)
    assert detail.status_code == 200
    d = detail.json()
    assert d["cost_credits"] == 30
    assert d["query_plan"]["count"] == 30

    session = await _make_session()
    try:
        job = (
            await session.execute(select(Job).where(Job.id == uuid.UUID(d["id"])))
        ).scalar_one()
        ledger = (
            (
                await session.execute(
                    select(CreditLedger).where(CreditLedger.job_id == job.id)
                )
            )
            .scalars()
            .all()
        )
        assert len(ledger) == 1
        assert ledger[0].delta == -30
        assert ledger[0].reason == "job_hold"
    finally:
        await session.close()
        await dispose_engine()


async def test_create_job_insufficient_credits(client):
    headers = await _register(client, "broke@example.com")
    r = await client.post(
        "/api/v1/jobs", json={"query": "150 lawyers in Karachi"}, headers=headers
    )
    assert r.status_code == 402, r.text
    assert r.json()["detail"] == {"error": "insufficient_credits"}

    me = await client.get("/api/v1/me", headers=headers)
    assert me.json()["credits"] == 100  # nothing deducted


async def test_create_job_query_too_short(client):
    headers = await _register(client, "short@example.com")
    r = await client.post("/api/v1/jobs", json={"query": "hi"}, headers=headers)
    assert r.status_code == 422


async def test_list_jobs_only_own(client):
    a = await _register(client, "owner@example.com")
    b = await _register(client, "other@example.com")
    r = await client.post(
        "/api/v1/jobs", json={"query": "10 cafes in Islamabad"}, headers=a
    )
    job_id = r.json()["id"]

    r2 = await client.get("/api/v1/jobs", headers=b)
    assert r2.status_code == 200
    assert all(j["id"] != job_id for j in r2.json())

    r3 = await client.get("/api/v1/jobs", headers=a)
    assert any(j["id"] == job_id for j in r3.json())


async def test_job_ownership_404s(client):
    a = await _register(client, "mine@example.com")
    b = await _register(client, "thief@example.com")
    r = await client.post(
        "/api/v1/jobs", json={"query": "12 hotels in Lahore"}, headers=a
    )
    job_id = r.json()["id"]

    # another user must not learn the job exists
    for path in (f"/api/v1/jobs/{job_id}", f"/api/v1/jobs/{job_id}/leads",
                 f"/api/v1/jobs/{job_id}/download?format=csv"):
        r2 = await client.get(path, headers=b)
        assert r2.status_code == 404, path

    # owner can see it
    r3 = await client.get(f"/api/v1/jobs/{job_id}", headers=a)
    assert r3.status_code == 200

    # unknown id -> 404 as well
    r4 = await client.get(
        "/api/v1/jobs/00000000-0000-0000-0000-000000000000", headers=a
    )
    assert r4.status_code == 404


async def test_download_rejected_before_success(client):
    headers = await _register(client, "early@example.com")
    r = await client.post(
        "/api/v1/jobs", json={"query": "8 dentists in Multan"}, headers=headers
    )
    job_id = r.json()["id"]
    r2 = await client.get(f"/api/v1/jobs/{job_id}/download?format=csv", headers=headers)
    assert r2.status_code == 409


async def test_download_format_validation(client):
    headers = await _register(client, "fmt@example.com")
    r = await client.post(
        "/api/v1/jobs", json={"query": "9 gyms in Rawalpindi"}, headers=headers
    )
    job_id = r.json()["id"]
    r2 = await client.get(f"/api/v1/jobs/{job_id}/download?format=pdf", headers=headers)
    assert r2.status_code == 422


async def test_enqueue_failure_refunds_and_returns_503(client, monkeypatch):
    """Queue unreachable -> job refused (503), hold refunded, job recorded failed."""
    from app.api import jobs as jobs_api

    async def _down(*_args, **_kwargs) -> bool:
        return False

    monkeypatch.setattr(jobs_api, "enqueue_run_lead_job", _down)

    headers = await _register(client, "queue-down@example.com")
    r = await client.post(
        "/api/v1/jobs", json={"query": "10 cafes in Islamabad"}, headers=headers
    )
    assert r.status_code == 503, r.text
    assert r.json()["detail"] == {"error": "queue_unavailable"}

    # hold was refunded in full
    me = await client.get("/api/v1/me", headers=headers)
    assert me.json()["credits"] == 100

    # the refused job is visible as failed (never silently queued)
    r2 = await client.get("/api/v1/jobs", headers=headers)
    jobs = r2.json()
    assert jobs and jobs[0]["status"] == "failed"
    detail = await client.get(f"/api/v1/jobs/{jobs[0]['id']}", headers=headers)
    assert "queue_unavailable" in (detail.json().get("error") or "")
