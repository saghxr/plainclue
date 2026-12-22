"""Stage 1: PLAN — natural-language query -> validated LeadQuery.

Two paths:
- MOCK_LLM=1: deterministic RULE-BASED parser (regex extraction from the query
  text; no network, no LLM call, no canned response — it parses whatever query
  it is given). Used for the real-Apify integration test and labeled as
  rule-based in its report.
- real: OpenAI-compatible chat completions + Pydantic validation, retried once.
"""
from __future__ import annotations

import json
import re
from typing import Any

import httpx
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from app.config import Settings
from app.schemas import LeadQuery

_COUNT_RE = re.compile(r"\b(\d{1,3})\b")
_RATING_RE = re.compile(r"(\d+(?:\.\d+)?)\s*\+?\s*(?:stars?|rating)", re.I)
_REVIEWS_RE = re.compile(r"(\d{1,4})\s*\+?\s*(?:reviews?)", re.I)
_LOCATION_RE = re.compile(
    r"\b(?:in|near|at)\s+([A-Za-z0-9 .,'-]+?)(?:\s+(?:without|with|that|which|and)\b|$)",
    re.I,
)
# "no website" intent in all supported phrasings
_NO_WEBSITE_RE = re.compile(
    r"without\s+(?:a\s+|any\s+)?website"
    r"|do(?:es)?\s+not\s+have\s+(?:a\s+|any\s+)?website"
    r"|don'?t\s+have\s+(?:a\s+|any\s+)?website"
    r"|bina\s+website"
    r"|(?:^|\s)no\s+website",
    re.I,
)
_WITH_WEBSITE_RE = re.compile(r"\bwith\s+(?:a\s+)?website", re.I)
# leading command/filler words stripped from search terms
# ("Find 30 bakeries in ..." -> search term "bakeries", not "Find")
_PLAN_STOPWORDS = frozenset(
    {
        "find", "get", "show", "list", "search", "return", "give", "need",
        "want", "fetch", "lookup", "look", "please", "me", "i", "us", "the",
        "a", "an", "my", "our", "to", "for", "all", "some", "any", "top",
        "best", "good", "of", "and", "that", "which", "with", "without",
        "in", "near", "around", "from", "one", "ones", "where", "what",
    }
)


class PlannerError(Exception):
    pass


def _mock_plan(raw: str) -> LeadQuery:
    text = raw.strip()
    low = text.lower()

    count = 30
    m = _COUNT_RE.search(text)
    if m:
        c = int(m.group(1))
        count = max(1, min(200, c))

    location = ""
    lm = _LOCATION_RE.search(text)
    if lm:
        location = lm.group(1).strip(" .,'-")

    no_website: bool | None = None
    if _NO_WEBSITE_RE.search(low):
        no_website = True
    elif _WITH_WEBSITE_RE.search(low):
        no_website = False

    min_rating = None
    rm = _RATING_RE.search(text)
    if rm:
        min_rating = float(rm.group(1))

    min_reviews = 0
    vm = _REVIEWS_RE.search(text)
    if vm:
        min_reviews = int(vm.group(1))

    # business type = leading tokens before the location phrase (skip numbers
    # and leading command verbs like "Find" / "Show me the best")
    head = text[: lm.start()] if lm else text
    # drop trailing clauses: "that don't have a website", "with website", ...
    for pat in (_NO_WEBSITE_RE, _WITH_WEBSITE_RE, re.compile(r"\b(?:that|which)\b", re.I)):
        clause = pat.search(head)
        if clause:
            head = head[: clause.start()]
    head = head.strip()
    tokens = [t for t in re.split(r"\s+", head) if t and not t.isdigit()]
    while tokens and tokens[0].lower().strip(",.:;!?") in _PLAN_STOPWORDS:
        tokens.pop(0)
    search_terms = tokens[-3:] if tokens else ["business"]

    return LeadQuery(
        search_terms=search_terms,
        location=location or "United States",
        filters={
            "min_rating": min_rating,
            "min_reviews": min_reviews,
            "no_website": no_website,
        },
        count=count,
        sort="rating_desc",
    )


def _retryable(exc: BaseException) -> bool:
    """Retry only on timeouts/connection errors and 5xx/429 responses."""
    if isinstance(exc, httpx.HTTPStatusError):
        code = exc.response.status_code
        return code >= 500 or code == 429
    return isinstance(exc, httpx.TransportError)


@retry(
    retry=retry_if_exception(_retryable),
    stop=stop_after_attempt(3),
    wait=wait_exponential(multiplier=1, min=1, max=8),
    reraise=True,
)
async def _call_llm(messages: list[dict], settings: Settings) -> str:
    url = settings.llm_base_url.rstrip("/") + "/chat/completions"
    payload = {
        "model": settings.llm_model,
        "messages": messages,
        "temperature": 0,
        "response_format": {"type": "json_object"},
    }
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post(
            url,
            json=payload,
            headers={
                "Authorization": f"Bearer {settings.llm_api_key}",
                "Content-Type": "application/json",
            },
        )
        resp.raise_for_status()
        data = resp.json()
    return data["choices"][0]["message"]["content"]


def _extract_json(content: str) -> dict[str, Any]:
    # tolerate ```json fences or stray prose
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", content, re.S)
    if fenced:
        return json.loads(fenced.group(1))
    obj = re.search(r"\{.*\}", content, re.S)
    if not obj:
        raise PlannerError("LLM did not return JSON")
    return json.loads(obj.group(0))


_SYSTEM_PROMPT = (
    "Convert the user's lead request into JSON matching this schema:\n"
    "{\n"
    '  "search_terms": ["bakery"],          // 1..5 strings\n'
    '  "location": "Lahore, Pakistan",       // free text for the Places search\n'
    '  "filters": {\n'
    '    "min_rating": 4.0,                  // optional float\n'
    '    "min_reviews": 0,                   // int\n'
    '    "no_website": true,    // true->business WITHOUT a website; false->WITH; null->any\n'
    '    "categories_include": ["bakery"],   // optional keywords\n'
    '    "categories_exclude": []            // optional keywords\n'
    "  },\n"
    '  "fields": ["name","phone","rating"],  // informational\n'
    '  "count": 30,                          // 1..200\n'
    '  "sort": "rating_desc"                 // rating_desc|reviews_desc|relevance\n'
    "}\n"
    "Rules: 'no_website' means the business must NOT have a website. If the user says "
    "'no website'/'bina website' set no_website true. If the user mentions quality "
    "(rating/reviews) set min_* accordingly. Output ONLY JSON."
)


async def _real_plan(raw: str, settings: Settings) -> LeadQuery:
    messages = [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {"role": "user", "content": raw},
    ]
    content = await _call_llm(messages, settings)
    try:
        data = _extract_json(content)
        return LeadQuery.model_validate(data)
    except Exception as exc:  # validation or parse error -> one retry
        messages.append(
            {
                "role": "user",
                "content": (
                    f"Your output failed validation: {exc}. Fix it and output ONLY valid JSON."
                ),
            }
        )
        content = await _call_llm(messages, settings)
        try:
            data = _extract_json(content)
            return LeadQuery.model_validate(data)
        except Exception as retry_exc:  # noqa: BLE001 — single retry exhausted
            raise PlannerError(f"invalid LLM output: {retry_exc}") from retry_exc


async def plan_query(raw: str, settings: Settings) -> LeadQuery:
    if settings.mock_llm:
        return _mock_plan(raw)
    if not settings.llm_api_key:
        raise PlannerError("LLM_API_KEY is not configured; set MOCK_LLM=1 or provide a key")
    return await _real_plan(raw, settings)
