"""Credits: hold on enqueue, full refund when the job fails, ledger rows."""
from __future__ import annotations

from sqlalchemy import select

from app.config import get_settings
from app.db import dispose_engine, get_sessionmaker, init_db
from app.models import CreditLedger, User
from app.services.apify import ApifyError


async def _register(client, email: str) -> dict[str, str]:
    r = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "supersecret", "name": "C"},
    )
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def test_refund_on_failed_job(client, monkeypatch):
    from app.worker.tasks import run_lead_job

    headers = await _register(client, "refund@example.com")

    r = await client.post(
        "/api/v1/jobs", json={"query": "20 electricians in Dallas TX"}, headers=headers
    )
    assert r.status_code == 202, r.text
    job_id = r.json()["id"]

    # hold: 100 - 20 = 80
    me = await client.get("/api/v1/me", headers=headers)
    assert me.json()["credits"] == 80

    # force the SCRAPE stage to blow up
    async def _boom(*_args, **_kwargs):
        raise ApifyError("apify down")

    monkeypatch.setattr("app.worker.tasks.run_apify_detailed", _boom)

    await dispose_engine()
    try:
        await run_lead_job({}, job_id)
    finally:
        pass

    # job failed + full refund
    r = await client.get(f"/api/v1/jobs/{job_id}", headers=headers)
    body = r.json()
    assert body["status"] == "failed", body
    assert "apify down" in (body["error"] or "")

    me = await client.get("/api/v1/me", headers=headers)
    assert me.json()["credits"] == 100

    # ledger has both hold and refund rows
    init_db(get_settings())
    session = get_sessionmaker()()
    try:
        user = (
            await session.execute(select(User).where(User.email == "refund@example.com"))
        ).scalar_one()
        rows = (
            (
                await session.execute(
                    select(CreditLedger)
                    .where(CreditLedger.user_id == user.id)
                    .order_by(CreditLedger.id)
                )
            )
            .scalars()
            .all()
        )
        assert [(row.delta, row.reason) for row in rows] == [
            (-20, "job_hold"),
            (20, "job_refund"),
        ]
    finally:
        await session.close()
        await dispose_engine()
