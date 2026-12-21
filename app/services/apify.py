"""Stage 2: SCRAPE — Apify Google Places crawler (real) or mock generator.

NEVER calls Google directly; only the Apify actor `compass/crawler-google-places`.
"""
from __future__ import annotations

import asyncio
import random
from typing import Any

import httpx
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from app.config import Settings
from app.schemas import LeadQuery

APIFY_BASE = "https://api.apify.com/v2"
# canonical API form of actor id compass/crawler-google-places
ACTOR = "compass~crawler-google-places"

# placeMinimumStars enum -> value; choose largest <= min_rating.
_STAR_STEPS = [
    (2.0, "two"),
    (2.5, "twoAndHalf"),
    (3.0, "three"),
    (3.5, "threeAndHalf"),
    (4.0, "four"),
    (4.5, "fourAndHalf"),
]


class ApifyError(Exception):
    """Raised for non-retryable Apify failures (auth/billing/rate-limit)."""


def _retryable(exc: BaseException) -> bool:
    """Retry only on timeouts/connection errors and 5xx responses.

    401/402/429 surface as ApifyError (never retried).
    """
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code >= 500
    return isinstance(exc, httpx.TransportError)


def _map_stars(min_rating: float | None) -> str:
    if min_rating is None:
        return ""
    best = ""
    for threshold, value in _STAR_STEPS:
        if min_rating >= threshold:
            best = value
    return best  # "" when below the smallest step


def _website_mode(no_website: bool | None) -> str:
    if no_website is True:
        return "withoutWebsite"
    if no_website is False:
        return "withWebsite"
    return "allPlaces"


def _max_crawled(count: int) -> int:
    return max(20, min(100, count * 2))


def _build_body(plan: LeadQuery, settings: Settings) -> dict[str, Any]:
    return {
        "searchStringsArray": plan.search_terms,
        "locationQuery": plan.location,
        "maxCrawledPlacesPerSearch": _max_crawled(plan.count),
        "language": "en",
        "website": _website_mode(plan.filters.no_website),
        "placeMinimumStars": _map_stars(plan.filters.min_rating),
        "maxReviews": 0,
        "maxImages": 0,
        "maxTotalChargeUsd": settings.apify_max_charge_usd,
    }


# ---------------------------------------------------------------------------
# Mock generator (zero external keys)
# ---------------------------------------------------------------------------
_CITIES = ["Lahore", "Karachi", "Islamabad", "Faisalabad", "Multan", "Rawalpindi"]
_KINDS = ["Bakery", "Cafe", "Restaurant", "Electrician", "Plumber", "Real Estate"]


def _mock_places(plan: LeadQuery) -> list[dict[str, Any]]:
    random.seed(abs(hash("".join(plan.search_terms))) % (2**31))
    no_website = plan.filters.no_website
    out: list[dict[str, Any]] = []
    for i in range(25):
        pid = f"mock_{i:03d}"
        # honour the plan's website filter the way the real actor would
        if no_website is True:
            has_site = False
        elif no_website is False:
            has_site = True
        else:
            has_site = i % 2 == 0
        has_phone = i % 3 != 0
        has_email = i % 4 != 0
        city = _CITIES[i % len(_CITIES)]
        kind = _KINDS[i % len(_KINDS)]
        place: dict[str, Any] = {
            "placeId": pid,
            "title": f"{kind} {city} #{i}",
            "name": f"{kind} {city} #{i}",
            "categoryName": kind,
            "rating": round(4.0 + (i % 6) * 0.2, 1),  # 4.0 .. 5.0
            "reviewsCount": 12 + i * 7,
            "cityName": city,
            "address": f"{100 + i} Main St, {city}, PB 54000",
            "url": f"https://www.google.com/maps/place/?q=place_id:{pid}",
            "phone": f"+92 300 {1000 + i:04d}" if has_phone else None,
            "email": f"contact{i}@{kind.lower().replace(' ', '')}.example" if has_email else None,
            "permanentlyClosed": False,
            "temporarilyClosed": False,
            "location": {"lat": 31.5 + i * 0.01, "lng": 74.3 + i * 0.01},
        }
        if has_site:
            slug = f"{kind.lower().replace(' ', '')}-{i}"
            # unique .invalid host per lead: instant NXDOMAIN, no dedupe collision
            place["website"] = f"https://{slug}.invalid/"
        else:
            place["website"] = None
        out.append(place)
    return out


# ---------------------------------------------------------------------------
# Real Apify client
# ---------------------------------------------------------------------------
def _auth_err(resp: httpx.Response) -> None:
    if resp.status_code in (401, 402, 429):
        msg = {
            401: "Apify auth failed (check APIFY_TOKEN)",
            402: "Apify quota/billing exhausted",
            429: "Apify rate limit hit",
        }[resp.status_code]
        raise ApifyError(msg)


def _raise_status(resp: httpx.Response, token: str) -> None:
    """raise_for_status with the API token scrubbed out of the message.

    Apify tokens travel as a query parameter, and httpx error messages embed
    the full URL — secrets must never reach logs or job.error.
    """
    try:
        resp.raise_for_status()
    except httpx.HTTPStatusError as e:
        msg = str(e).replace(token, "***") if token else str(e)
        raise httpx.HTTPStatusError(msg, request=e.request, response=e.response) from None


@retry(
    retry=retry_if_exception(_retryable),
    stop=stop_after_attempt(3),
    wait=wait_exponential(multiplier=1, min=1, max=8),
    reraise=True,
)
async def _start_run(plan: LeadQuery, settings: Settings) -> str:
    url = f"{APIFY_BASE}/acts/{ACTOR}/runs?token={settings.apify_token}&waitForFinish=0"
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post(url, json=_build_body(plan, settings))
        _auth_err(resp)
        _raise_status(resp, settings.apify_token)
        return resp.json()["data"]["id"]


@retry(
    retry=retry_if_exception(_retryable),
    stop=stop_after_attempt(3),
    wait=wait_exponential(multiplier=1, min=1, max=8),
    reraise=True,
)
async def _get_run(run_id: str, settings: Settings) -> dict[str, Any]:
    url = f"{APIFY_BASE}/actor-runs/{run_id}?token={settings.apify_token}"
    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.get(url)
        _auth_err(resp)
        _raise_status(resp, settings.apify_token)
        return resp.json()["data"]


@retry(
    retry=retry_if_exception(_retryable),
    stop=stop_after_attempt(3),
    wait=wait_exponential(multiplier=1, min=1, max=8),
    reraise=True,
)
async def _fetch_items(dataset_id: str, settings: Settings) -> list[dict[str, Any]]:
    url = f"{APIFY_BASE}/datasets/{dataset_id}/items?format=json&clean=true"
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.get(url, headers={"Authorization": f"Bearer {settings.apify_token}"})
        _raise_status(resp, settings.apify_token)
        return resp.json()


def _is_cost_key(key: str) -> bool:
    low = key.lower()
    return any(s in low for s in ("cost", "usage", "charge", "usd", "compute"))


def _run_meta(plan: LeadQuery, settings: Settings, run: dict[str, Any]) -> dict[str, Any]:
    """Run metadata for reporting: id, status, exact actor input, cost fields.

    The input body never contains the token (it travels as a query param), and
    cost keys are whatever the Apify run object exposes (usageTotalUsd etc.).
    """
    return {
        "run_id": run.get("id"),
        "dataset_id": run.get("defaultDatasetId"),
        "status": run.get("status"),
        "input": _build_body(plan, settings),
        "cost": {k: v for k, v in run.items() if _is_cost_key(k)},
    }


async def _real_run(
    plan: LeadQuery, settings: Settings
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    run_id = await _start_run(plan, settings)
    deadline = asyncio.get_running_loop().time() + 600  # cap 10 minutes
    dataset_id: str | None = None
    run: dict[str, Any] = {"id": run_id}
    while True:
        run = await _get_run(run_id, settings)
        status = run.get("status")
        if status == "SUCCEEDED":
            dataset_id = run.get("defaultDatasetId")
            break
        if status in ("FAILED", "ABORTED", "TIMED-OUT"):
            raise ApifyError(f"Apify run {status}")
        if asyncio.get_running_loop().time() > deadline:
            raise ApifyError("Apify run timed out (10 min)")
        await asyncio.sleep(3)
    if not dataset_id:
        raise ApifyError("Apify run succeeded but produced no dataset")
    items = await _fetch_items(dataset_id, settings)
    return items, _run_meta(plan, settings, run)


async def run_apify_detailed(
    plan: LeadQuery, settings: Settings
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Like run_apify but also returns run metadata (id/status/input/cost)."""
    if settings.mock_apify:
        return _mock_places(plan), {
            "run_id": None,
            "dataset_id": None,
            "status": "MOCK",
            "input": _build_body(plan, settings),
            "cost": {},
        }
    if not settings.apify_token:
        raise ApifyError("APIFY_TOKEN is not configured; set MOCK_APIFY=1 or provide a token")
    try:
        return await _real_run(plan, settings)
    except ApifyError:
        raise
    except httpx.HTTPError as exc:
        # network/TLS/timeout after tenacity retries — classify for the job stage
        raise ApifyError(f"Apify request failed: {exc}") from exc


async def run_apify(plan: LeadQuery, settings: Settings) -> list[dict[str, Any]]:
    places, _meta = await run_apify_detailed(plan, settings)
    return places
