"""Planner: mock heuristic extraction + real LLM path with validation retry."""
from __future__ import annotations

import json

import pytest

from app.config import Settings
from app.services.planner import PlannerError, plan_query

VALID_PLAN = {
    "search_terms": ["plumber"],
    "location": "Austin, TX",
    "filters": {"min_rating": 4.0, "min_reviews": 10, "no_website": None},
    "fields": ["name", "phone"],
    "count": 10,
    "sort": "reviews_desc",
}


def _settings(**overrides) -> Settings:
    base = dict(
        app_secret="test-secret-test-secret-test-secret-test-sec",
        mock_llm=True,
        llm_api_key="test-key",
        llm_base_url="http://llm.invalid/v1",
    )
    base.update(overrides)
    return Settings(**base)


async def test_mock_plan_extracts_quality_terms():
    plan = await plan_query(
        "20 electricians in Dallas TX with 4.3+ rating and 25+ reviews",
        _settings(),
    )
    assert plan.count == 20
    assert plan.location == "Dallas TX"
    assert plan.filters.min_rating == 4.3
    assert plan.filters.min_reviews == 25
    assert any("electrician" in t for t in plan.search_terms)
    assert plan.sort == "rating_desc"


async def test_mock_plan_no_website():
    plan = await plan_query("30 bakeries in Lahore without website", _settings())
    assert plan.filters.no_website is True
    assert plan.location == "Lahore"
    assert plan.count == 30


async def test_mock_plan_with_website():
    plan = await plan_query("12 cafes in Karachi with website", _settings())
    assert plan.filters.no_website is False
    assert plan.count == 12


async def test_mock_plan_is_valid_leadquery():
    from app.schemas import LeadQuery

    plan = await plan_query("30 bakeries in Lahore", _settings())
    LeadQuery.model_validate(plan.model_dump())  # must round-trip


async def test_real_plan_retries_after_invalid_json(monkeypatch):
    settings = _settings(mock_llm=False)
    calls: list[list[dict]] = []

    async def fake_llm(messages, _settings_arg):
        calls.append(messages)
        if len(calls) == 1:
            return "sorry, no json here"
        return json.dumps(VALID_PLAN)

    monkeypatch.setattr("app.services.planner._call_llm", fake_llm)
    plan = await plan_query("10 plumbers in Austin", settings)

    assert len(calls) == 2  # one retry with the validation error fed back
    assert plan.count == 10
    assert plan.sort == "reviews_desc"
    # the retry message must carry the failure explanation
    assert "failed validation" in calls[1][-1]["content"]


async def test_real_plan_retries_after_schema_violation(monkeypatch):
    settings = _settings(mock_llm=False)
    calls: list[list[dict]] = []

    async def fake_llm(messages, _settings_arg):
        calls.append(messages)
        if len(calls) == 1:
            # count out of range -> Pydantic rejection
            bad = dict(VALID_PLAN, count=9999)
            return json.dumps(bad)
        return json.dumps(VALID_PLAN)

    monkeypatch.setattr("app.services.planner._call_llm", fake_llm)
    plan = await plan_query("10 plumbers in Austin", settings)
    assert len(calls) == 2
    assert plan.count == 10


async def test_real_plan_fails_after_single_retry(monkeypatch):
    settings = _settings(mock_llm=False)

    async def always_bad(messages, _settings_arg):
        return "still no json"

    monkeypatch.setattr("app.services.planner._call_llm", always_bad)
    with pytest.raises(PlannerError):
        await plan_query("10 plumbers in Austin", settings)


async def test_real_plan_requires_api_key(monkeypatch):
    settings = _settings(mock_llm=False, llm_api_key="")
    with pytest.raises(PlannerError):
        await plan_query("10 plumbers in Austin", settings)
