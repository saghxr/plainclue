"""M5: Resend email delivery — optional feature, correct payload, retries."""
from __future__ import annotations

import json

import httpx

from app.config import Settings
from app.services.deliver import email_ready


def _settings(**overrides) -> Settings:
    base = dict(
        app_secret="test-secret-test-secret-test-secret-test-sec",
        resend_api_key="re_test_key",
        from_email="leads@plainclue.app",
    )
    base.update(overrides)
    return Settings(**base)


def _install(handler, monkeypatch):
    real_client = httpx.AsyncClient

    def factory(*args, **kwargs):
        kwargs.pop("transport", None)
        return real_client(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr("app.services.deliver.httpx.AsyncClient", factory)


def test_email_disabled_without_key(monkeypatch):
    def handler(request):  # pragma: no cover
        raise AssertionError("must not call Resend without a key")

    _install(handler, monkeypatch)
    import asyncio

    ok = asyncio.run(email_ready("user@example.com", "job-1", _settings(resend_api_key="")))
    assert ok is False


async def test_email_ready_posts_spec_payload(monkeypatch):
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["headers"] = dict(request.headers)
        captured["json"] = json.loads(request.content)
        return httpx.Response(200, json={"id": "email-1"})

    _install(handler, monkeypatch)
    ok = await email_ready("user@example.com", "abc-123", _settings())

    assert ok is True
    assert captured["url"] == "https://api.resend.com/emails"
    assert captured["headers"]["authorization"] == "Bearer re_test_key"
    body = captured["json"]
    assert body["from"] == "Leads <leads@plainclue.app>"  # spec wrapping
    assert body["to"] == ["user@example.com"]
    assert body["subject"] == "Your lead list is ready"
    assert "/api/v1/jobs/abc-123/download?format=xlsx" in body["html"]


async def test_email_client_error_returns_false_without_retry(monkeypatch):
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        return httpx.Response(422, json={"error": "bad from"})

    _install(handler, monkeypatch)
    ok = await email_ready("user@example.com", "j", _settings())
    assert ok is False
    assert calls["n"] == 1  # 4xx is not retried


async def test_email_retries_5xx_then_succeeds(monkeypatch):
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] < 3:
            return httpx.Response(500)
        return httpx.Response(200, json={"id": "e"})

    _install(handler, monkeypatch)
    ok = await email_ready("user@example.com", "j", _settings())
    assert ok is True
    assert calls["n"] == 3  # 3x bounded retry on 5xx


async def test_email_link_is_absolute_when_public_base_url_set(monkeypatch):
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["json"] = json.loads(request.content)
        return httpx.Response(200, json={"id": "email-1"})

    _install(handler, monkeypatch)
    ok = await email_ready(
        "user@example.com",
        "abc-123",
        _settings(public_base_url="https://leads.example.com/"),
    )
    assert ok is True
    href = 'href="https://leads.example.com/api/v1/jobs/abc-123/download?format=xlsx"'
    assert href in captured["json"]["html"]
