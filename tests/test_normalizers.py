"""M4: normalizers — phones, email cleaning (all noise rules), cfemail,
city extraction, URL variants."""
from __future__ import annotations

from app.services.normalizers import (
    JUNK_TLDS,
    NOISE_DOMAINS,
    NOISE_LOCALPARTS,
    cfemail_decode,
    city_from_address,
    clean_emails,
    extract_emails,
    normalize_phone,
    root_domain_of,
    website_variants,
)


# ---------------------------------------------------------------------------
# Phone
# ---------------------------------------------------------------------------
def test_nanp_ten_digits_formatted():
    assert normalize_phone("4155552671") == "(415) 555-2671"
    assert normalize_phone("(415) 555-2671") == "(415) 555-2671"
    assert normalize_phone("415-555-2671") == "(415) 555-2671"


def test_nanp_eleven_digits_with_leading_1():
    assert normalize_phone("1-415-555-2671") == "(415) 555-2671"
    assert normalize_phone("14155552671") == "(415) 555-2671"


def test_international_kept_as_is():
    assert normalize_phone("+92 300 1234567") == "+923001234567"
    assert normalize_phone("+1 415 555 2671") == "+14155552671"  # plus wins
    assert normalize_phone("+44 20 7946 0958") == "+442079460958"


def test_other_numbers_bare_digits():
    assert normalize_phone("020 7946 0958") == "02079460958"


def test_empty_and_garbage():
    assert normalize_phone(None) is None
    assert normalize_phone("") is None
    assert normalize_phone("abc") is None
    assert normalize_phone("+") is None


# ---------------------------------------------------------------------------
# Email cleaning — every noise rule
# ---------------------------------------------------------------------------
def test_all_noise_domains_dropped():
    for dom in NOISE_DOMAINS:
        primary, extras = clean_emails([f"info@{dom}"])
        assert primary is None and extras == [], dom


def test_all_noise_localparts_dropped():
    for local in NOISE_LOCALPARTS:
        primary, extras = clean_emails([f"{local}@realshop.com"])
        assert primary is None and extras == [], local


def test_junk_tlds_dropped():
    for tld in JUNK_TLDS:
        primary, _ = clean_emails([f"photo@site.{tld}"])
        assert primary is None, tld
    assert clean_emails(["hello@site.com"])[0] == "hello@site.com"


def test_invalid_formats_dropped():
    assert clean_emails(["not-an-email", "a@b", "@x.com"])[0] is None


def test_on_domain_beats_priority_local():
    primary, _ = clean_emails(
        ["sales@other.com", "info@shop.com"], domain="www.shop.com"
    )
    assert primary == "info@shop.com"


def test_priority_local_ranking_among_same_domain():
    primary, extras = clean_emails(
        ["billing@shop.com", "sales@shop.com", "contact@shop.com"], domain="shop.com"
    )
    assert primary == "sales@shop.com"
    assert extras == ["contact@shop.com", "billing@shop.com"]


def test_extras_capped_at_three():
    emails = [f"user{i}@shop.com" for i in range(5)]
    primary, extras = clean_emails(emails, domain="shop.com")
    assert primary is not None
    assert len(extras) == 3


def test_ranking_prefers_on_domain_then_priority():
    primary, _ = clean_emails(
        ["zzz@shop.com", "info@elsewhere.com"], domain="shop.com"
    )
    assert primary == "zzz@shop.com"  # domain match outweighs priority local


# ---------------------------------------------------------------------------
# Cloudflare data-cfemail
# ---------------------------------------------------------------------------
def _cf_encode(text: str, key: int = 0x1A) -> str:
    return bytes([key] + [ord(c) ^ key for c in text]).hex()


def test_cfemail_decode_roundtrip():
    blob = _cf_encode("info@shop.com")
    assert cfemail_decode(blob) == "info@shop.com"


def test_cfemail_invalid_hex_returns_empty():
    assert cfemail_decode("zzzz") == ""
    assert cfemail_decode("") == ""


def test_extract_emails_includes_mailto_regex_and_cfemail():
    blob = _cf_encode("hidden@shop.com")
    html = (
        '<a href="mailto:Hello@Shop.com">mail</a>'
        f'<span data-cfemail="{blob}">cf</span>'
        "<p>reach us at sales@shop.com</p>"
    )
    found = extract_emails(html)
    assert "hello@shop.com" in found
    assert "hidden@shop.com" in found
    assert "sales@shop.com" in found
    assert len(found) == len(set(found))  # de-duped


# ---------------------------------------------------------------------------
# City from address
# ---------------------------------------------------------------------------
def test_city_from_us_style_address():
    assert city_from_address("123 Main St, Austin, TX 78701") == "Austin"
    assert city_from_address("500 Market St, San Francisco, CA 94105") == "San Francisco"


def test_city_from_address_no_match():
    assert city_from_address("somewhere") is None
    assert city_from_address(None) is None
    assert city_from_address("") is None


# ---------------------------------------------------------------------------
# URL variants — order: as-is -> scheme swap -> add/remove www -> bare roots
# ---------------------------------------------------------------------------
def test_variants_order_for_www_https():
    v = website_variants("https://www.site.com/page")
    assert v == [
        "https://www.site.com/page",  # as-is
        "http://www.site.com/page",  # scheme swap
        "https://site.com/page",  # remove www
        "https://site.com",  # bare root
        "https://www.site.com",  # bare root www
    ]


def test_variants_order_for_bare_http_with_path():
    v = website_variants("http://site.com/a/b")
    assert v[0] == "http://site.com/a/b"  # as-is first
    assert v[1] == "https://site.com/a/b"  # scheme swap
    assert v[2] == "http://www.site.com/a/b"  # add www
    assert "http://site.com" in v  # bare root


def test_variants_missing_scheme_gets_https():
    v = website_variants("site.com")
    assert v[0] == "https://site.com"
    assert "http://site.com" in v
    assert "https://www.site.com" in v


def test_variants_empty():
    assert website_variants(None) == []
    assert website_variants("") == []


def test_variants_dedupe():
    v = website_variants("https://site.com")
    assert len(v) == len(set(v))


def test_root_domain_of():
    assert root_domain_of("https://www.site.com/x") == "site.com"
    assert root_domain_of("http://site.com:8080/x") == "site.com"
    assert root_domain_of(None) is None
    assert root_domain_of("site.com") == "site.com"
