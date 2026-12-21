"""M3: real Apify client verified against a mocked Apify REST API.

Live calls need APIFY_TOKEN + network (unavailable in CI/sandbox), so the real
code path (start run -> poll -> fetch dataset) is exercised through
httpx.MockTransport with the exact URLs/bodies the spec mandates.
"""
from __future__ import annotations

import asyncio
import json

import httpx
import pytest

from app.config import Settings
from app.schemas import LeadQuery
from app.services.apify import (
    ApifyError,
    _build_body,
    _map_stars,
    _max_crawled,
    _mock_places,
    _website_mode,
    run_apify,
)


def _settings(**overrides) -> Settings:
    base = dict(
        app_secret="test-secret-test-secret-test-secret-test-sec",
        mock_apify=False,
        apify_token="apify-test-token",
    )
    base.update(overrides)
    return Settings(**base)


def _plan(**overrides) -> LeadQuery:
    base = dict(search_terms=["electrician"], location="Dallas, TX", count=20)
    base.update(overrides)
    return LeadQuery(**base)


# ---------------------------------------------------------------------------
# Mapping units (spec: stage SCRAPE)
# ---------------------------------------------------------------------------
def test_map_stars_largest_enum_not_exceeding_min_rating():
    assert _map_stars(None) == ""
    assert _map_stars(1.9) == ""
    assert _map_stars(2.0) == "two"
    assert _map_stars(2.4) == "two"
    assert _map_stars(2.5) == "twoAndHalf"
    assert _map_stars(3.7) == "threeAndHalf"
    assert _map_stars(4.0) == "four"
    assert _map_stars(4.3) == "four"  # spec's example
    assert _map_stars(4.5) == "fourAndHalf"
    assert _map_stars(4.9) == "fourAndHalf"


def test_website_mode():
    assert _website_mode(True) == "withoutWebsite"
    assert _website_mode(False) == "withWebsite"
    assert _website_mode(None) == "allPlaces"


def test_max_crawled_clamp():
    assert _max_crawled(5) == 20   # lower bound
    assert _max_crawled(30) == 60  # count * 2
    assert _max_crawled(200) == 100  # upper bound


def test_build_body_shape():
    body = _build_body(_plan(count=20), _settings())
    assert body == {
        "searchStringsArray": ["electrician"],
        "locationQuery": "Dallas, TX",
        "maxCrawledPlacesPerSearch": 40,
        "language": "en",
        "website": "allPlaces",
        "placeMinimumStars": "",
        "maxReviews": 0,
        "maxImages": 0,
        "maxTotalChargeUsd": 2.0,
    }


def test_build_body_with_filters():
    plan = _plan(count=20, filters={"min_rating": 4.3, "no_website": True})
    body = _build_body(plan, _settings())
    assert body["placeMinimumStars"] == "four"
    assert body["website"] == "withoutWebsite"


# ---------------------------------------------------------------------------
# Real run lifecycle against mocked Apify REST
# ---------------------------------------------------------------------------
def _install_transport(monkeypatch, handler, module="app.services.apify"):
    real_client = httpx.AsyncClient  # capture before patching to avoid recursion

    def factory(*args, **kwargs):
        kwargs.pop("transport", None)
        return real_client(transport=httpx.MockTransport(handler))

    monkeypatch.setattr(f"{module}.httpx.AsyncClient", factory)


def test_real_run_start_poll_dataset(monkeypatch):
    seen: list[tuple[str, str]] = []
    bodies: dict[str, dict] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, str(request.url.path)))
        if request.method == "POST":
            bodies["start"] = json.loads(request.content)
            assert "token=apify-test-token" in str(request.url)
            assert "waitForFinish=0" in str(request.url)
            return httpx.Response(201, json={"data": {"id": "run-123"}})
        if request.url.path == "/v2/actor-runs/run-123":
            return httpx.Response(
                200,
                json={"data": {"status": "SUCCEEDED", "defaultDatasetId": "ds-9"}},
            )
        if request.url.path == "/v2/datasets/ds-9/items":
            return httpx.Response(200, json=[{"placeId": "p1", "title": "Bob"}])
        return httpx.Response(404)

    _install_transport(monkeypatch, handler)

    # poll interval would sleep 3s on pending states; first poll succeeds here
    places = asyncio.run(run_apify(_plan(), _settings()))

    assert places == [{"placeId": "p1", "title": "Bob"}]
    assert seen == [
        ("POST", "/v2/acts/compass~crawler-google-places/runs"),
        ("GET", "/v2/actor-runs/run-123"),
        ("GET", "/v2/datasets/ds-9/items"),
    ]
    # start body must carry the spec's field set
    assert bodies["start"]["searchStringsArray"] == ["electrician"]
    assert bodies["start"]["maxCrawledPlacesPerSearch"] == 40
    assert bodies["start"]["language"] == "en"


def test_real_run_polls_until_succeeded(monkeypatch):
    polls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            return httpx.Response(201, json={"data": {"id": "r2"}})
        if request.url.path == "/v2/actor-runs/r2":
            polls["n"] += 1
            if polls["n"] < 3:
                return httpx.Response(200, json={"data": {"status": "RUNNING"}})
            return httpx.Response(
                200,
                json={"data": {"status": "SUCCEEDED", "defaultDatasetId": "d2"}},
            )
        if request.url.path == "/v2/datasets/d2/items":
            return httpx.Response(200, json=[{"placeId": "x"}])
        return httpx.Response(404)

    _install_transport(monkeypatch, handler)

    # neutralise the 3s poll delay without breaking the event loop
    real_sleep = asyncio.sleep

    async def fast_sleep(delay, *args, **kwargs):
        await real_sleep(0)

    monkeypatch.setattr("app.services.apify.asyncio.sleep", fast_sleep)

    places = asyncio.run(run_apify(_plan(), _settings()))
    assert places == [{"placeId": "x"}]
    assert polls["n"] == 3


@pytest.mark.parametrize("status,expected", [(401, "auth"), (402, "quota"), (429, "rate")])
def test_auth_billing_rate_errors_fail_fast(monkeypatch, status, expected):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json={"error": "nope"})

    _install_transport(monkeypatch, handler)

    with pytest.raises(ApifyError) as exc:
        asyncio.run(run_apify(_plan(), _settings()))
    assert expected in str(exc.value)


def test_run_failure_status_raises(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            return httpx.Response(201, json={"data": {"id": "r3"}})
        return httpx.Response(200, json={"data": {"status": "FAILED"}})

    _install_transport(monkeypatch, handler)

    with pytest.raises(ApifyError, match="FAILED"):
        asyncio.run(run_apify(_plan(), _settings()))


def test_missing_token_raises(monkeypatch):
    with pytest.raises(ApifyError, match="APIFY_TOKEN"):
        asyncio.run(run_apify(_plan(), _settings(apify_token="")))


# ---------------------------------------------------------------------------
# Mock mode
# ---------------------------------------------------------------------------
def test_mock_places_returns_25_varied():
    places = _mock_places(_plan())
    assert len(places) == 25
    ratings = [p["rating"] for p in places]
    assert all(4.0 <= r <= 5.0 for r in ratings)
    assert any(p["website"] for p in places)
    assert any(not p["website"] for p in places)
    assert any(not p["phone"] for p in places)
    assert len({p["placeId"] for p in places}) == 25


def test_mock_places_honours_no_website():
    places = _mock_places(_plan(filters={"no_website": True}))
    assert all(p["website"] is None for p in places)
    places = _mock_places(_plan(filters={"no_website": False}))
    assert all(p["website"] for p in places)


async def test_run_apify_mock_flag_short_circuits(monkeypatch):
    places = await run_apify(_plan(), _settings(mock_apify=True))
    assert len(places) == 25


async def test_run_apify_detailed_mock_metadata():
    from app.services.apify import run_apify_detailed

    places, meta = await run_apify_detailed(_plan(), _settings(mock_apify=True))
    assert len(places) == 25
    assert meta["status"] == "MOCK"
    assert meta["cost"] == {}
    # actor input (never contains the token) must match the spec body
    assert meta["input"]["searchStringsArray"] == ["electrician"]
    assert meta["input"]["maxCrawledPlacesPerSearch"] == 40


async def test_run_apify_detailed_real_metadata(monkeypatch):
    from app.services.apify import run_apify_detailed

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            return httpx.Response(201, json={"data": {"id": "r9"}})
        if request.url.path == "/v2/actor-runs/r9":
            return httpx.Response(
                200,
                json={
                    "data": {
                        "status": "SUCCEEDED",
                        "defaultDatasetId": "d9",
                        "usageTotalUsd": 0.045,
                        "id": "r9",
                    }
                },
            )
        if request.url.path == "/v2/datasets/d9/items":
            return httpx.Response(200, json=[{"placeId": "x"}])
        return httpx.Response(404)

    _install_transport(monkeypatch, handler)
    places, meta = await run_apify_detailed(_plan(), _settings())
    assert places == [{"placeId": "x"}]
    assert meta["run_id"] == "r9"
    assert meta["dataset_id"] == "d9"
    assert meta["status"] == "SUCCEEDED"
    assert meta["cost"] == {"usageTotalUsd": 0.045}
    assert "token" not in str(meta).lower()
