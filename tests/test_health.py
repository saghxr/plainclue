"""Health endpoint checks (db reachable via overridden session)."""
from __future__ import annotations


async def test_healthz(client):
    resp = await client.get("/api/v1/healthz")
    assert resp.status_code == 200
    body = resp.json()
    assert body["db"] is True
    assert "redis" in body and "ok" in body


async def test_healthz_alias(client):
    resp = await client.get("/healthz")
    assert resp.status_code == 200
    assert resp.json()["db"] is True
