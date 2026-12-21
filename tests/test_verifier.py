"""M4: verifier — classification, signals, page parsing, lead retention."""
from __future__ import annotations

import asyncio

import httpx

from app.config import Settings
from app.services.verifier import (
    detect_click_to_call,
    detect_quote_path,
    detect_service_area,
    verify_leads,
)


def _settings() -> Settings:
    return Settings(
        app_secret="test-secret-test-secret-test-secret-test-sec",
        mock_llm=True,
        mock_apify=True,
    )


def _place(**overrides) -> dict:
    base = {
        "placeId": "p1",
        "title": "Bob's Bakery",
        "categoryName": "Bakery",
        "rating": 4.5,
        "reviewsCount": 42,
        "cityName": "Lahore",
        "address": "123 Main St, Lahore, PB 54000",
        "website": "https://bobsbakery.test",
        "phone": None,
        "email": None,
        "url": "https://maps.example/place/p1",
    }
    base.update(overrides)
    return base


def _install(handler, monkeypatch):
    real_client = httpx.AsyncClient

    def factory(*args, **kwargs):
        kwargs.pop("transport", None)
        kwargs.setdefault("follow_redirects", True)
        return real_client(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr("app.services.verifier.httpx.AsyncClient", factory)


# ---------------------------------------------------------------------------
# The three signal regexes (spec-required units)
# ---------------------------------------------------------------------------
def test_signal_click_to_call():
    assert detect_click_to_call('<a href="tel:+15551234567">Call now</a>')
    assert detect_click_to_call("onclick=\"location.href='tel:5551234567'\"")
    assert not detect_click_to_call("<p>Call us at 555-1234</p>")
    assert not detect_click_to_call("")


def test_signal_service_area():
    assert detect_service_area("We serve the greater Dallas area")
    assert detect_service_area("Our service area covers these zip codes:")
    assert detect_service_area("We serve within 50 miles of Houston")
    assert detect_service_area("Areas we serve: counties of Collin and Denton")
    assert not detect_service_area("Open Monday through Friday, 9 to 5")


def test_signal_quote_path_text():
    assert detect_quote_path("Get a quote in 2 minutes")
    assert detect_quote_path("Request an estimate today")
    assert detect_quote_path("Book online for an appointment")
    assert not detect_quote_path("Contact us for more information")


def test_signal_quote_path_form_and_generic_contact_form():
    from bs4 import BeautifulSoup

    quote_form = BeautifulSoup(
        '<form><input name="quote_details"/><button>Send</button></form>', "lxml"
    )
    assert detect_quote_path("", quote_form)

    generic = BeautifulSoup(
        '<form><input name="name"/><input name="email"/><textarea/></form>', "lxml"
    )
    assert not detect_quote_path("Contact us", generic)


# ---------------------------------------------------------------------------
# Classification via mocked website fetches
# ---------------------------------------------------------------------------
async def test_live_on_first_variant(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            text="<html><head><title>Bob's Bakery</title></head>"
            "<body><p>We serve the greater Lahore area. "
            'Call us at +92 300 1234567. '
            '<a href="tel:+923001234567">Call</a> '
            '<a href="/contact">Contact us</a> '
            'email: <a href="mailto:info@bobsbakery.test">info</a></p></body></html>',
            headers={"content-type": "text/html"},
        )

    _install(handler, monkeypatch)
    out = await verify_leads([_place()], _settings())
    v = out[0]["verification"]
    assert v["website_status"] == "LIVE"
    assert v["website_title"] == "Bob's Bakery"
    assert v["has_click_to_call"] is True
    assert v["service_area"] is True
    assert out[0]["email"] == "info@bobsbakery.test"
    # no Google phone -> page phone extracted (NANP-style kept international)
    assert out[0]["phone"] == "+923001234567"
    assert v["phone_source"] == "page"


async def test_live_fixed_via_variant(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.scheme == "http":
            return httpx.Response(404)
        return httpx.Response(200, text="<html><title>OK</title><body>hi</body></html>")

    _install(handler, monkeypatch)
    # as-is is http (first variant 404) -> https swap works -> LIVE_FIXED
    out = await verify_leads([_place(website="http://bobsbakery.test")], _settings())
    v = out[0]["verification"]
    assert v["website_status"] == "LIVE_FIXED"
    assert out[0]["website"].startswith("https://")


async def test_dead_404(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404)

    _install(handler, monkeypatch)
    out = await verify_leads([_place()], _settings())
    v = out[0]["verification"]
    assert v["website_status"] == "DEAD"
    # non-LIVE lead is KEPT with the recheck note
    assert "recheck from browser" in v["notes"]
    assert out[0]["name"] == "Bob's Bakery"


async def test_blocked_403(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403)

    _install(handler, monkeypatch)
    out = await verify_leads([_place()], _settings())
    assert out[0]["verification"]["website_status"] == "BLOCKED"


async def test_unreachable_connect_error(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("nope")

    _install(handler, monkeypatch)
    out = await verify_leads([_place()], _settings())
    assert out[0]["verification"]["website_status"] == "UNREACHABLE"


async def test_timeout_classification(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow")

    _install(handler, monkeypatch)
    out = await verify_leads([_place()], _settings())
    assert out[0]["verification"]["website_status"] == "TIMEOUT"


async def test_social_url_kept_with_note(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:  # pragma: no cover
        raise AssertionError("social URLs must not be fetched")

    _install(handler, monkeypatch)
    out = await verify_leads(
        [_place(website="https://www.facebook.com/bobsbakery")], _settings()
    )
    v = out[0]["verification"]
    assert v["website_status"] == "SOCIAL"
    assert "social-only listing" in v["notes"]
    assert out[0]["website"] == "https://www.facebook.com/bobsbakery"


async def test_no_website_status_none(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:  # pragma: no cover
        raise AssertionError("no website -> no fetch")

    _install(handler, monkeypatch)
    out = await verify_leads([_place(website=None)], _settings())
    assert out[0]["verification"]["website_status"] == "NONE"
    assert out[0]["website"] is None


# ---------------------------------------------------------------------------
# Subpages + emails + city fill
# ---------------------------------------------------------------------------
async def test_subpage_signals_and_email_merge(monkeypatch):
    home = (
        "<html><head><title>Shop</title></head><body>"
        '<a href="/contact-us">Contact</a>'
        "<p>sales@bobsbakery.test</p></body></html>"
    )
    sub = (
        "<html><body><p>Get a free quote today</p>"
        "office@bobsbakery.test</body></html>"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/contact"):
            return httpx.Response(200, text=sub, headers={"content-type": "text/html"})
        return httpx.Response(200, text=home, headers={"content-type": "text/html"})

    _install(handler, monkeypatch)
    out = await verify_leads([_place()], _settings())
    v = out[0]["verification"]
    # quote signal only appears on the subpage
    assert v["quote_path"] is True
    # primary from homepage, subpage email promoted to extras
    assert out[0]["email"] == "sales@bobsbakery.test"
    assert "office@bobsbakery.test" in v["emails_extra"]


async def test_city_from_address_when_missing(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404)

    _install(handler, monkeypatch)
    place = _place(
        cityName=None,
        address="500 Market St, San Francisco, CA 94105",
        website=None,
    )
    out = await verify_leads([place], _settings())
    assert out[0]["city"] == "San Francisco"


async def test_city_from_nominatim_when_nothing_else(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        if "nominatim" in request.url.host:
            assert request.url.params["zoom"] == "10"
            assert request.headers["user-agent"]
            return httpx.Response(
                200, json={"address": {"city": "Dallas", "county": "Dallas County"}}
            )
        raise AssertionError("unexpected fetch")

    _install(handler, monkeypatch)
    monkeypatch.setattr("app.services.verifier._last_nominatim_call", 0.0)
    place = _place(
        cityName=None,
        address=None,
        website=None,
        location={"lat": 32.77, "lng": -96.79},
    )
    out = await verify_leads([place], _settings())
    assert out[0]["city"] == "Dallas"


async def test_batch_survives_bad_lead(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text="<html><body>ok</body></html>")

    _install(handler, monkeypatch)
    places = [
        _place(placeId="a", website=None),
        _place(placeId="b"),  # live
        _place(placeId="c", rating="not-a-number"),  # exercises defensive paths
    ]
    out = await verify_leads(places, _settings())
    assert len(out) == 3
    assert all(o["verification"]["website_status"] for o in out)


async def test_compass_output_field_names(monkeypatch):
    """compass/crawler-google-places emits totalScore/city/phoneUnformatted."""
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404)

    _install(handler, monkeypatch)
    place = _place(
        website=None,
        rating=None,
        totalScore=4.6,
        cityName=None,
        city="Lahore",
        phone=None,
        phoneUnformatted="+92 42 111 222 333",
        reviewsCount=57,
    )
    out = await verify_leads([place], _settings())
    lead = out[0]
    assert lead["rating"] == 4.6
    assert lead["city"] == "Lahore"
    assert lead["phone"] == "+9242111222333"
    assert lead["reviews"] == 57
    assert lead["verification"]["phone_source"] == "google"


async def test_google_email_used_when_no_website_extraction(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404)

    _install(handler, monkeypatch)
    out = await verify_leads([_place(email="hello@fromgoogle.test")], _settings())
    assert out[0]["email"] == "hello@fromgoogle.test"


def test_verify_leads_is_concurrency_bounded():
    import inspect

    src = inspect.getsource(verify_leads)
    assert "Semaphore" in src
    assert "max_concurrency" in src


# ensure the module imports cleanly under asyncio.run style too
def test_verify_runs_under_plain_event_loop(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404)

    _install(handler, monkeypatch)
    out = asyncio.run(verify_leads([_place()], _settings()))
    assert out[0]["verification"]["website_status"] == "DEAD"
