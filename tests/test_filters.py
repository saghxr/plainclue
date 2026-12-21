"""Stage FILTER + SCORE: closed/category/dedupe/thresholds/no_website, scoring."""
from __future__ import annotations

import math

from app.schemas import LeadQuery
from app.services.filters import filter_places
from app.services.scorer import score_and_sort


def _plan(**filter_kwargs) -> LeadQuery:
    return LeadQuery(
        search_terms=["bakery"],
        location="Lahore",
        filters=filter_kwargs,
        count=50,
    )


def _place(pid: str = "p1", **overrides) -> dict:
    base = {
        "placeId": pid,
        "title": "Sweet Bakery",
        "categoryName": "Bakery",
        "rating": 4.5,
        "reviewsCount": 10,
        "website": None,
    }
    base.update(overrides)
    return base


def _run(places, plan=None):
    stats: dict = {}
    out = filter_places(places, plan or _plan(), stats)
    return out, stats


def test_closed_places_dropped():
    places = [
        _place("a", permanentlyClosed=True),
        _place("b", temporarilyClosed=True),
        _place("c"),
    ]
    out, stats = _run(places)
    assert [p["placeId"] for p in out] == ["c"]
    assert stats["scraped"] == 3
    assert stats["after_filter"] == 1


def test_no_website_true_drops_with_website():
    out, _ = _run([_place("a"), _place("b", website="https://x.com")], _plan(no_website=True))
    assert [p["placeId"] for p in out] == ["a"]


def test_no_website_false_drops_without_website():
    out, _ = _run([_place("a"), _place("b", website="https://x.com")], _plan(no_website=False))
    assert [p["placeId"] for p in out] == ["b"]


def test_categories_include_case_insensitive_substring():
    plan = _plan(categories_include=["baker"])
    places = [
        _place("a", categoryName="Bakery"),
        _place("b", categoryName="Coffee Shop", title="Joe's Cafe"),
    ]
    out, _ = _run(places, plan)
    assert [p["placeId"] for p in out] == ["a"]


def test_default_excludes_apply():
    out, _ = _run(
        [_place("a"), _place("b", title="Bakery Parts Supply", categoryName="Parts")]
    )
    assert [p["placeId"] for p in out] == ["a"]


def test_explicit_include_overrides_default_exclude():
    plan = _plan(categories_include=["wholesale"])
    out, _ = _run(
        [_place("a", title="Wholesale Bakery", categoryName="Bakery")], plan
    )
    assert len(out) == 1


def test_user_categories_exclude():
    plan = _plan(categories_exclude=["cookie"])
    places = [
        _place("a", title="Cookie Bakery"),
        _place("b", title="Bread Bakery"),
    ]
    out, _ = _run(places, plan)
    assert [p["placeId"] for p in out] == ["b"]


def test_dedupe_by_place_id():
    out, stats = _run([_place("dup"), _place("dup", title="Other")])
    assert len(out) == 1
    assert stats["dedupe_removed"] == 1


def test_dedupe_by_website_domain():
    places = [
        _place("a", website="https://www.site.com/page"),
        _place("b", website="http://site.com/other"),
        _place("c", website="https://other.net"),
    ]
    out, _ = _run(places)
    assert [p["placeId"] for p in out] == ["a", "c"]


def test_min_rating_exact_enforcement():
    plan = _plan(min_rating=4.0)
    places = [
        _place("a", rating=4.0),
        _place("b", rating=3.9),
        _place("c", rating=None),
    ]
    out, _ = _run(places, plan)
    assert [p["placeId"] for p in out] == ["a"]


def test_rating_reads_compass_total_score_field():
    """Real actor emits `totalScore`, not `rating` — thresholds must still apply."""
    plan = _plan(min_rating=4.0)
    places = [
        _place("a", rating=None, totalScore=4.4),
        _place("b", rating=None, totalScore=3.2),
        _place("c", rating=None),  # no rating anywhere
    ]
    out, _ = _run(places, plan)
    assert [p["placeId"] for p in out] == ["a"]


def test_min_reviews_exact_enforcement():
    plan = _plan(min_reviews=25)
    places = [
        _place("a", reviewsCount=25),
        _place("b", reviewsCount=24),
        _place("c", reviewsCount=None),
    ]
    out, _ = _run(places, plan)
    assert [p["placeId"] for p in out] == ["a"]


# ---------------------------------------------------------------------------
# SCORE
# ---------------------------------------------------------------------------
def _leads():
    return [
        {"name": "low", "rating": 4.0, "reviews": 10, "phone": "1", "email": None,
         "verification": {"website_status": "UNREACHABLE"}},
        {"name": "high", "rating": 5.0, "reviews": 100, "phone": "2", "email": "a@b.c",
         "verification": {"website_status": "LIVE"}},
        {"name": "mid", "rating": 4.5, "reviews": 50, "phone": None, "email": "c@d.e",
         "verification": {"website_status": "BLOCKED"}},
    ]


def test_score_formula_and_sort_rating_desc():
    plan = LeadQuery(search_terms=["x"], location="y", count=10, sort="rating_desc")
    out, stats = score_and_sort(_leads(), plan)
    assert [x["name"] for x in out] == ["high", "mid", "low"]
    expected = round(5.0 * math.log1p(100), 4)
    assert out[0]["score"] == expected
    assert stats["qualified"] == 3
    assert stats["with_email"] == 2
    assert stats["with_phone"] == 2
    assert stats["website_live"] == 1
    assert stats["website_blocked"] == 1


def test_sort_reviews_desc():
    plan = LeadQuery(search_terms=["x"], location="y", count=10, sort="reviews_desc")
    out, _ = score_and_sort(_leads(), plan)
    assert [x["name"] for x in out] == ["high", "mid", "low"]


def test_cap_to_count():
    plan = LeadQuery(search_terms=["x"], location="y", count=2, sort="rating_desc")
    out, stats = score_and_sort(_leads(), plan)
    assert len(out) == 2
    assert stats["qualified"] == 2


def test_phone_required_when_fields_include_phone():
    plan = LeadQuery(
        search_terms=["x"], location="y", fields=["name", "phone"], count=10
    )
    out, _ = score_and_sort(_leads(), plan)
    assert all(x.get("phone") for x in out)
    assert len(out) == 2


def test_phone_not_required_when_fields_omit_it():
    plan = LeadQuery(search_terms=["x"], location="y", fields=["name"], count=10)
    out, _ = score_and_sort(_leads(), plan)
    assert len(out) == 3
