"""Auth flow: register, login, /me, duplicate, bad creds, missing token."""
from __future__ import annotations


async def _register(client, email, password="supersecret", name="A"):
    return await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "name": name},
    )


async def test_register_login_me(client):
    r = await _register(client, "a@example.com", name="Alice")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["access_token"]
    assert body["user"]["credits"] == 100
    assert body["user"]["email"] == "a@example.com"

    r2 = await client.post(
        "/api/v1/auth/login",
        json={"email": "a@example.com", "password": "supersecret"},
    )
    assert r2.status_code == 200, r2.text
    tok = r2.json()["access_token"]

    r3 = await client.get("/api/v1/me", headers={"Authorization": f"Bearer {tok}"})
    assert r3.status_code == 200
    assert r3.json()["email"] == "a@example.com"


async def test_register_short_password_rejected(client):
    r = await client.post(
        "/api/v1/auth/register",
        json={"email": "short@example.com", "password": "123"},
    )
    assert r.status_code == 422


async def test_register_duplicate(client):
    await _register(client, "dup@example.com")
    r = await _register(client, "dup@example.com")
    assert r.status_code == 409


async def test_login_wrong_password(client):
    await _register(client, "b@example.com")
    r = await client.post(
        "/api/v1/auth/login",
        json={"email": "b@example.com", "password": "nopewrong"},
    )
    assert r.status_code == 401


async def test_me_requires_token(client):
    r = await client.get("/api/v1/me")
    assert r.status_code == 401


async def test_me_bad_token(client):
    r = await client.get(
        "/api/v1/me", headers={"Authorization": "Bearer not-a-real-token"}
    )
    assert r.status_code == 401


async def test_register_and_login_normalize_email_case(client):
    """Emails are stored lowercase so mixed-case login always matches."""
    r = await client.post(
        "/api/v1/auth/register",
        json={"email": "Mixed.Case@Example.COM", "password": "supersecret", "name": "M"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["user"]["email"] == "mixed.case@example.com"

    r2 = await client.post(
        "/api/v1/auth/login",
        json={"email": "MIXED.case@example.com", "password": "supersecret"},
    )
    assert r2.status_code == 200, r2.text
