"""Stage 4: VERIFY — fetch each candidate website, classify, extract signals.

Rules implemented per spec:
- URL variants in order: as-is -> scheme swap -> add/remove www -> bare root.
- Classify LIVE / LIVE_FIXED / DEAD / BLOCKED / UNREACHABLE / TIMEOUT / SOCIAL.
- On LIVE: parse homepage + up to 2 same-host subpages; extract emails (with
  noise filtering + ranking), click-to-call / service-area / quote-path signals,
  page phone, and city fill (address regex, then Nominatim reverse).
- Non-LIVE leads are KEPT (Google data is still valid).
"""
from __future__ import annotations

import asyncio
import re
import ssl
import time
from typing import Any

import httpx
from bs4 import BeautifulSoup

from app.config import Settings
from app.services.normalizers import (
    city_from_address,
    clean_emails,
    extract_emails,
    normalize_phone,
    root_domain_of,
    website_variants,
)

UA_DESKTOP = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
)
UA_MOBILE = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
)
SOCIAL_HOSTS = {"facebook.com", "instagram.com", "fb.com", "fb.me", "t.co"}

# Signal regexes (exposed for unit tests).
CLICK_TO_CALL_RE = re.compile(r'tel:|tel:\s*["\']?\+?[\d\s().\-]{7,}')
SERVICE_AREA_RE = re.compile(
    r"service area|areas we serve|we serve|proudly serving|serving the greater|"
    r"coverage area|our service area|zip codes|counties|within \d+ ?miles",
    re.I,
)
QUOTE_PATH_RE = re.compile(
    r"get a quote|free quote|quote online|request a quote|free estimate|"
    r"estimate online|request an estimate|book online|schedule online|request service",
    re.I,
)
FORM_SIGNAL_RE = re.compile(
    r"quote|estimate|appointment|book|schedule|service request", re.I
)
PAGE_PHONE_RE = re.compile(r"\+?\d[\d\s().\-]{7,}\d")
SUBPAGE_LINK_RE = re.compile(r"contact|quote|estimate|about|service", re.I)

TIMEOUT = httpx.Timeout(connect=6.0, read=12.0, write=10.0, pool=6.0)
MAX_BYTES = 120 * 1024


def detect_click_to_call(html_text: str) -> bool:
    return bool(CLICK_TO_CALL_RE.search(html_text or ""))


def detect_service_area(text: str) -> bool:
    return bool(SERVICE_AREA_RE.search(text or ""))


def detect_quote_path(text: str, soup: BeautifulSoup | None = None) -> bool:
    if QUOTE_PATH_RE.search(text or ""):
        return True
    if soup is not None:
        for form in soup.find_all("form"):
            if FORM_SIGNAL_RE.search(form.get_text(" ")):
                return True
            # field names/labels: quote|estimate|appointment|book|schedule|...
            for tag in form.find_all(["input", "textarea", "select", "button"]):
                attrs = " ".join(
                    str(tag.get(a, "")) for a in ("name", "id", "placeholder", "aria-label")
                )
                if FORM_SIGNAL_RE.search(attrs):
                    return True
    return False


def _is_ssl_error(exc: BaseException) -> bool:
    """httpx has no dedicated SSLError — SSL failures ride inside ConnectError."""
    seen: set[int] = set()
    cur: BaseException | None = exc
    while cur is not None and id(cur) not in seen:
        seen.add(id(cur))
        if isinstance(cur, ssl.SSLError):
            return True
        lowered = str(cur).lower()
        if "ssl" in lowered or "certificate" in lowered:
            return True
        cur = cur.__cause__ or cur.__context__
    return False


def _status_from_code(code: int) -> str:
    if code in (404, 410):
        return "DEAD"
    if code in (401, 403, 429, 503):
        return "BLOCKED"
    if 500 <= code < 600:
        return "UNREACHABLE"
    return "BLOCKED"


async def _fetch(client: httpx.AsyncClient, url: str, ua: str) -> tuple[int, str, str]:
    headers = {"User-Agent": ua, "Accept-Language": "en-US,en;q=0.9"}
    async with client.stream("GET", url, headers=headers, timeout=TIMEOUT) as resp:
        chunks = b""
        async for chunk in resp.aiter_bytes(8192):
            chunks += chunk
            if len(chunks) >= MAX_BYTES:
                break
        return resp.status_code, chunks.decode("utf-8", "replace"), str(resp.url)


async def _try_website(client: httpx.AsyncClient, website: str) -> tuple[str, str, str]:
    """Return (status, final_url, html). Tries URL variants in order."""
    variants = website_variants(website)
    host = root_domain_of(website) or ""
    if any(h in host for h in SOCIAL_HOSTS):
        return "SOCIAL", website, ""

    last_exc: Exception | None = None
    for idx, url in enumerate(variants):
        ua = UA_DESKTOP if idx % 2 == 0 else UA_MOBILE
        fetched: tuple[int, str, str] | None = None
        try:
            fetched = await _fetch(client, url, ua)
        except httpx.HTTPError as e:
            if _is_ssl_error(e):
                # spec: verify=False fallback on SSLError
                try:
                    fetched = await _fetch_insecure(client, url, ua)
                except Exception as e2:  # noqa: BLE001
                    last_exc = e2
                    continue
            else:
                last_exc = e
                continue
        except Exception as e:  # noqa: BLE001
            last_exc = e
            continue
        if fetched is None:
            continue
        code, html, final = fetched

        if 200 <= code < 300:
            status = "LIVE" if idx == 0 else "LIVE_FIXED"
            return status, final, html
        if idx == len(variants) - 1:
            return _status_from_code(code), url, html

    # exhausted variants
    if isinstance(last_exc, httpx.TimeoutException):
        return "TIMEOUT", website, ""
    if last_exc is not None:
        return "UNREACHABLE", website, ""
    return "TIMEOUT", website, ""


async def _fetch_insecure(client: httpx.AsyncClient, url: str, ua: str) -> tuple[int, str, str]:
    transport = httpx.AsyncHTTPTransport(verify=False)
    async with httpx.AsyncClient(transport=transport, timeout=TIMEOUT) as c:
        return await _fetch(c, url, ua)


async def _subpages(client: httpx.AsyncClient, base_url: str, soup: BeautifulSoup) -> list[str]:
    base_host = root_domain_of(base_url)
    links: list[str] = []
    for a in soup.find_all("a", href=True):
        href = a["href"]
        if not SUBPAGE_LINK_RE.search(a.get_text(" ")) and not SUBPAGE_LINK_RE.search(href):
            continue
        if href.startswith("/"):
            links.append(base_url.rstrip("/") + href)
        elif href.startswith("http") and root_domain_of(href) == base_host:
            links.append(href)
        if len(links) >= 2:
            break
    return links


async def _parse_page(
    client: httpx.AsyncClient, base_url: str, html: str
) -> dict[str, Any]:
    soup = BeautifulSoup(html, "lxml")
    text = soup.get_text(" ")
    emails = clean_emails(extract_emails(html), domain=root_domain_of(base_url))
    signals = {
        "has_click_to_call": detect_click_to_call(html),
        "service_area": detect_service_area(text),
        "quote_path": detect_quote_path(text, soup),
    }
    page_phone = None
    m = PAGE_PHONE_RE.search(text)
    if m:
        page_phone = normalize_phone(m.group(0))

    title = soup.title.get_text(strip=True) if soup.title else ""
    combined_emails = list(emails[1])
    # fetch up to 2 subpages and merge their emails/signals
    subpages = await _subpages(client, base_url, soup)
    for sub in subpages:
        try:
            _, sub_html, _ = await _fetch(client, sub, UA_DESKTOP)
        except Exception:  # noqa: BLE001
            continue
        sub_soup = BeautifulSoup(sub_html, "lxml")
        sub_text = sub_soup.get_text(" ")
        more = clean_emails(extract_emails(sub_html), domain=root_domain_of(sub))
        if more[0] and not emails[0]:
            emails = more
        if more[0]:
            combined_emails.append(more[0])
        combined_emails.extend(more[1])
        if detect_service_area(sub_text):
            signals["service_area"] = True
        if detect_quote_path(sub_text, sub_soup):
            signals["quote_path"] = True

    extras = []
    for e in combined_emails:
        if e != emails[0] and e not in extras:
            extras.append(e)
    return {
        "email": emails[0],
        "emails_extra": extras[:3],
        "phone_from_page": page_phone,
        "title": title,
        "signals": signals,
    }


_NOMINATIM_LOCK = asyncio.Lock()
_last_nominatim_call = 0.0


async def _nominatim_reverse(lat: float, lng: float) -> str | None:
    """Reverse-geocode a city, respecting Nominatim's 1 req/s policy."""
    global _last_nominatim_call
    url = "https://nominatim.openstreetmap.org/reverse"
    params = {"format": "json", "lat": lat, "lon": lng, "zoom": 10}
    async with _NOMINATIM_LOCK:
        wait = 1.1 - (time.monotonic() - _last_nominatim_call)
        if wait > 0:
            await asyncio.sleep(wait)
        _last_nominatim_call = time.monotonic()
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                resp = await client.get(
                    url, params=params, headers={"User-Agent": "plainclue-leadgen/0.1"}
                )
                resp.raise_for_status()
                addr = resp.json().get("address", {})
                for key in ("city", "town", "village", "municipality", "county"):
                    if addr.get(key):
                        return addr[key]
        except Exception:  # noqa: BLE001
            return None
    return None


def _as_int(value: Any) -> int | None:
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.isdigit():
        return int(value)
    return None


async def _verify_one(
    place: dict[str, Any], client: httpx.AsyncClient, settings: Settings
) -> dict[str, Any]:
    name = place.get("title") or place.get("name") or ""
    # compass/crawler-google-places field names, with generic fallbacks
    rating = place.get("totalScore")
    if rating is None:
        rating = place.get("rating")
    reviews = place.get("reviewsCount") or place.get("reviews")
    website = place.get("website")
    city = place.get("city") or place.get("cityName") or city_from_address(
        place.get("address")
    )
    state = place.get("state")

    verification: dict[str, Any] = {"notes": []}
    email = None
    emails_extra: list[str] = []
    page_phone = None
    notes: list[str] = []

    if not website:
        verification["website_status"] = "NONE"
    else:
        status, final_url, html = await _try_website(client, website)
        verification["website_status"] = status
        verification["website_final_url"] = final_url
        if status in ("LIVE", "LIVE_FIXED"):
            if final_url != website:
                website = final_url
            parsed = await _parse_page(client, final_url, html)
            email = parsed["email"]
            emails_extra = parsed["emails_extra"]
            page_phone = parsed["phone_from_page"]
            verification["website_title"] = parsed["title"]
            verification.update(
                {
                    "has_click_to_call": parsed["signals"]["has_click_to_call"],
                    "service_area": parsed["signals"]["service_area"],
                    "quote_path": parsed["signals"]["quote_path"],
                }
            )
        elif status == "SOCIAL":
            notes.append("social-only listing")
        else:
            notes.append("recheck from browser")

    # phone: prefer Google (formatted, then E.164), fall back to page text
    phone = normalize_phone(place.get("phone") or place.get("phoneUnformatted"))
    phone = phone or page_phone

    # city fill
    if not city and place.get("location"):
        loc = place["location"]
        lat = loc.get("lat") if isinstance(loc, dict) else None
        lng = loc.get("lng") if isinstance(loc, dict) else None
        if lat is not None and lng is not None:
            city = await _nominatim_reverse(lat, lng)

    verification["email"] = email
    verification["emails_extra"] = emails_extra
    if place.get("phone") or place.get("phoneUnformatted"):
        verification["phone_source"] = "google"
    elif page_phone:
        verification["phone_source"] = "page"
    else:
        verification["phone_source"] = None
    if notes:
        verification["notes"] = notes

    return {
        "name": name,
        "phone": phone,
        "rating": float(rating) if isinstance(rating, (int, float)) else None,
        "reviews": _as_int(reviews),
        "city": city,
        "state": state,
        "website": website,
        # Google-provided email as fallback; website-extracted email wins
        "email": email or place.get("email"),
        "data": place,
        "verification": verification,
        "google_listing_url": place.get("url"),
    }


async def verify_leads(
    places: list[dict[str, Any]], settings: Settings, max_concurrency: int = 16
) -> list[dict[str, Any]]:
    sem = asyncio.Semaphore(max_concurrency)

    async def _guarded(p):
        async with sem:
            try:
                return await _verify_one(p, client, settings)
            except Exception as exc:  # noqa: BLE001
                # never let one bad lead kill the batch
                return {
                    "name": p.get("title") or p.get("name"),
                    "phone": normalize_phone(p.get("phone") or p.get("phoneUnformatted")),
                    "rating": p.get("rating") or p.get("totalScore"),
                    "reviews": p.get("reviewsCount"),
                    "city": p.get("city") or p.get("cityName"),
                    "state": p.get("state"),
                    "website": p.get("website"),
                    "email": p.get("email"),
                    "data": p,
                    "verification": {"website_status": "ERROR", "notes": [str(exc)[:200]]},
                    "google_listing_url": p.get("url"),
                }

    async with httpx.AsyncClient(follow_redirects=True, timeout=TIMEOUT) as client:
        return await asyncio.gather(*[_guarded(p) for p in places])
