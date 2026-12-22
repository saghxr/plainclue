"""Stage 5: SCORE — apply plan filters, score, sort, cap to count."""
from __future__ import annotations

import math
from typing import Any

from app.schemas import LeadQuery


def _safe_score(rating: float | None, reviews: int | None) -> float:
    r = rating or 0.0
    n = reviews or 0
    return r * math.log1p(n)


def score_and_sort(
    leads: list[dict[str, Any]], plan: LeadQuery
) -> tuple[list[dict[str, Any]], dict]:
    """Filter by plan (phone required unless plan.fields omits it), score, sort, cap."""
    phone_required = "phone" in plan.fields

    kept: list[dict[str, Any]] = []
    for lead in leads:
        if phone_required and not lead.get("phone"):
            continue
        lead["score"] = round(_safe_score(lead.get("rating"), lead.get("reviews")), 4)
        kept.append(lead)

    if plan.sort == "reviews_desc":
        kept.sort(key=lambda x: (x.get("reviews") or 0, x.get("rating") or 0), reverse=True)
    elif plan.sort == "relevance":
        pass  # preserve input order
    else:  # rating_desc (default)
        kept.sort(key=lambda x: (x.get("rating") or 0, x.get("reviews") or 0), reverse=True)

    capped = kept[: plan.count]

    stats: dict[str, int] = {
        "qualified": len(capped),
        "with_email": sum(1 for x in capped if x.get("email")),
        "with_phone": sum(1 for x in capped if x.get("phone")),
        "website_live": sum(
            1
            for x in capped
            if (x.get("verification") or {}).get("website_status") in ("LIVE", "LIVE_FIXED")
        ),
        "website_blocked": sum(
            1
            for x in capped
            if (x.get("verification") or {}).get("website_status") == "BLOCKED"
        ),
    }
    return capped, stats
