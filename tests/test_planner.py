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


async def test_rule_based_plan_for_real_apify_test_query():
    """The exact real-Apify test query must plan correctly without an LLM.

    Rule-based path (MOCK_LLM=1): deterministic parsing, no OpenAI call.
    """
    plan = await plan_query(
        "Find 30 bakeries in Lahore, Pakistan that do not have a website. "
        "Return business name, phone number, Google rating, address, and "
        "Google Maps URL.",
        _settings(),
    )
    assert plan.search_terms == ["bakeries"]  # no command-verb junk ("Find")
    assert plan.location == "Lahore, Pakistan"
    assert plan.count == 30
    assert plan.filters.no_website is True  # "do not have a website"
    assert plan.filters.min_rating is None  # "Google rating" without threshold
    assert plan.filters.min_reviews == 0


async def test_rule_based_plan_relative_clause_before_location():
    plan = await plan_query("5 stores that don't have a website in Multan", _settings())
    assert plan.search_terms == ["stores"]
    assert plan.location == "Multan"
    assert plan.filters.no_website is True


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


async def test_real_plan_http_request_shape(monkeypatch):
    """The real LLM call must hit {base}/chat/completions with the spec payload."""
    import httpx

    settings = _settings(mock_llm=False, llm_base_url="http://llm.invalid/v1")
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["headers"] = dict(request.headers)
        captured["body"] = json.loads(request.content)
        content = json.dumps(VALID_PLAN)
        return httpx.Response(
            200, json={"choices": [{"message": {"content": content}}]}
        )

    real_client = httpx.AsyncClient

    def factory(*args, **kwargs):
        kwargs.pop("transport", None)
        return real_client(transport=httpx.MockTransport(handler))

    monkeypatch.setattr("app.services.planner.httpx.AsyncClient", factory)

    plan = await plan_query("10 plumbers in Austin", settings)

    assert captured["url"] == "http://llm.invalid/v1/chat/completions"
    assert captured["headers"]["authorization"] == "Bearer test-key"
    body = captured["body"]
    assert body["model"] == settings.llm_model
    assert body["temperature"] == 0
    assert body["response_format"] == {"type": "json_object"}
    assert body["messages"][0]["role"] == "system"
    assert body["messages"][1]["content"] == "10 plumbers in Austin"
    assert plan.location == "Austin, TX"
