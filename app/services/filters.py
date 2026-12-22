"""Stage 3: FILTER — closed, category, dedupe, min_rating/min_reviews.

Pure functions over the raw place dicts returned by Apify. Defensive field
access so the pipeline survives upstream schema drift.
"""
from __future__ import annotations

from typing import Any

from app.schemas import LeadQuery

# Applied unless the user explicitly *included* them via categories_include.
DEFAULT_EXCLUDES = [
    "supply",
    "store",
    "dealer",
    "charging",
    "parts",
    "wholesale",
    "manufacturer",
]


def _rating(place: dict) -> float | None:
    # compass/crawler-google-places emits `totalScore`; keep generic fallbacks
    for key in ("totalScore", "rating", "ratingValue"):
        v = place.get(key)
        if isinstance(v, (int, float)):
            return float(v)
    return None


def _reviews(place: dict) -> int | None:
    for key in ("reviewsCount", "reviews", "reviewCount", "user_ratings_total"):
        v = place.get(key)
        if isinstance(v, int):
            return v
        if isinstance(v, str) and v.isdigit():
            return int(v)
    return None


def _domain(url: str) -> str:
    u = url.strip().lower()
    if u.startswith("http://"):
        u = u[7:]
    elif u.startswith("https://"):
        u = u[8:]
    u = u.split("/", 1)[0].split("?", 1)[0]
    if u.startswith("www."):
        u = u[4:]
    return u


def _passes_category(place: dict, plan: LeadQuery) -> bool:
    inc = [k.lower() for k in plan.filters.categories_include]
    exc = [k.lower() for k in plan.filters.categories_exclude]
    effective_exc = exc + [d for d in DEFAULT_EXCLUDES if d not in inc]

    title = str(place.get("title") or place.get("name") or "")
    category = str(place.get("categoryName") or place.get("category") or "")
    text = f"{category} {title}".lower()

    if inc and not any(k in text for k in inc):
        return False
    return not any(k in text for k in effective_exc)


def _passes_thresholds(place: dict, plan: LeadQuery) -> bool:
    rating = _rating(place)
    reviews = _reviews(place)
    rating_ok = plan.filters.min_rating is None or (
        rating is not None and rating >= plan.filters.min_rating
    )
    reviews_ok = not plan.filters.min_reviews or (
        reviews is not None and reviews >= plan.filters.min_reviews
    )
    return rating_ok and reviews_ok


def filter_places(
    places: list[dict[str, Any]], plan: LeadQuery, stats: dict
) -> list[dict[str, Any]]:
    """Apply all post-scrape filters. Mutates `stats` with counts."""
    out: list[dict[str, Any]] = []

    closed = 0
    for p in places:
        if p.get("permanentlyClosed") or p.get("temporarilyClosed"):
            closed += 1
            continue
        # website presence filter (post-Apify safety net)
        if plan.filters.no_website is True and p.get("website"):
            continue
        if plan.filters.no_website is False and not p.get("website"):
            continue
        if not _passes_category(p, plan):
            continue
        if not _passes_thresholds(p, plan):
            continue
        out.append(p)

    # Dedupe by placeId, then by website domain.
    seen_ids: set[str] = set()
    seen_domains: set[str] = set()
    deduped: list[dict[str, Any]] = []
    for p in out:
        pid = str(p.get("placeId") or p.get("id") or "")
        if pid and pid in seen_ids:
            continue
        domain = ""
        web = p.get("website")
        if web:
            domain = _domain(web)
        if domain and domain in seen_domains:
            continue
        if pid:
            seen_ids.add(pid)
        if domain:
            seen_domains.add(domain)
        deduped.append(p)

    stats["scraped"] = len(places)
    stats["after_closed"] = len(places) - closed
    stats["after_filter"] = len(deduped)
    stats["dedupe_removed"] = len(out) - len(deduped)
    return deduped
