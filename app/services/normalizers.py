"""Normalizers: phones, emails, cities, URL variants, Cloudflare decode.

Pure, side-effect-free helpers so they can be unit-tested without network.
"""
from __future__ import annotations

import re
from urllib.parse import urlparse

# ---------------------------------------------------------------------------
# Phone
# ---------------------------------------------------------------------------
_NON_DIGITS = re.compile(r"\D")


def _strip_phone(raw: str) -> tuple[str, bool]:
    """Return (digits_only, had_plus)."""
    has_plus = "+" in raw
    cleaned = _NON_DIGITS.sub("", raw)
    return cleaned, has_plus


def normalize_phone(raw: str | None, default_country: str = "US") -> str | None:
    """Normalize a phone number.

    - Numbers with a leading '+' are kept international as-is.
    - NANP numbers (10 digits, or 11 starting with 1) are formatted (XXX) XXX-XXXX.
    - Anything else is returned as the bare digits.
    """
    if not raw:
        return None
    cleaned, had_plus = _strip_phone(raw)
    if not cleaned:
        return None

    if had_plus:
        return "+" + cleaned

    digits = cleaned
    if default_country == "US" and (len(digits) == 10 or (len(digits) == 11 and digits[0] == "1")):
        core = digits[-10:]
        return f"({core[0:3]}) {core[3:6]}-{core[6:10]}"
    return digits


# ---------------------------------------------------------------------------
# Email
# ---------------------------------------------------------------------------
NOISE_DOMAINS = {
    "example.com",
    "example.org",
    "example.net",
    "email.com",
    "domain.com",
    "mysite.com",
    "sentry.io",
    "wixpress.com",
    "proteusthemes.com",
    "elementor.com",
    "mailchi.mp",
    "googleapis.com",
    "w3.org",
    "schema.org",
}

NOISE_LOCALPARTS = {
    "example",
    "test",
    "user",
    "name",
    "email",
    "domain",
    "yourname",
    "noreply",
    "no-reply",
    "donotreply",
    "postmaster",
    "abuse",
}

# TLD-like tails that indicate image/css/js junk rather than a real domain.
JUNK_TLDS = {"png", "jpg", "jpeg", "gif", "css", "js", "svg", "webp", "ico"}

# Preferred local-parts when ranking on-domain vs generic.
PRIORITY_LOCALS = ["info", "sales", "office", "contact", "hello", "service"]

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")


def _root_domain(domain: str) -> str:
    parts = domain.lower().split(".")
    if len(parts) <= 2:
        return domain.lower()
    return ".".join(parts[-2:])


def cfemail_decode(hex_blob: str) -> str:
    """Decode a Cloudflare `data-cfemail` obfuscated address."""
    try:
        data = bytes.fromhex(hex_blob)
    except ValueError:
        return ""
    if not data:
        return ""
    key = data[0]
    return "".join(chr(b ^ key) for b in data[1:])


def extract_emails(text: str) -> list[str]:
    """Extract candidate emails from raw page text (regex + mailto + cfemail)."""
    found: list[str] = []
    # mailto: links
    for m in re.finditer(r"mailto:([A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})", text):
        found.append(m.group(1).lower())
    # Cloudflare obfuscated
    for m in re.finditer(r'data-cfemail="([0-9a-fA-F]+)"', text):
        decoded = cfemail_decode(m.group(1))
        if EMAIL_RE.fullmatch(decoded):
            found.append(decoded.lower())
    # plain regex
    for m in EMAIL_RE.finditer(text):
        found.append(m.group(0).lower())
    # de-dup preserving order
    seen = set()
    out = []
    for e in found:
        if e not in seen:
            seen.add(e)
            out.append(e)
    return out


def clean_emails(emails: list[str], domain: str | None = None) -> tuple[str | None, list[str]]:
    """Drop noise, rank on-domain first, return (primary, extras[max 3])."""
    valid: list[str] = []
    for e in emails:
        if not EMAIL_RE.fullmatch(e):
            continue
        local, _, dom = e.partition("@")
        dom = dom.lower()
        local = local.lower()
        if dom in NOISE_DOMAINS:
            continue
        if local in NOISE_LOCALPARTS:
            continue
        tld = dom.rsplit(".", 1)[-1]
        if tld in JUNK_TLDS:
            continue
        valid.append(e)

    if not valid:
        return None, []

    def rank(e: str) -> int:
        local, _, dom = e.partition("@")
        score = 0
        if domain and _root_domain(dom) == _root_domain(domain):
            score += 100
        try:
            score += len(PRIORITY_LOCALS) - PRIORITY_LOCALS.index(local.lower())
        except ValueError:
            score += 0
        return -score  # higher = better; sort ascending by negated rank

    ordered = sorted(valid, key=rank)
    primary = ordered[0]
    extras = ordered[1:4]
    return primary, extras


# ---------------------------------------------------------------------------
# City
# ---------------------------------------------------------------------------
_ADDRESS_CITY_RE = re.compile(r",\s*([^,]+),\s*[A-Za-z]{2}\s+\d{4,6}")


def city_from_address(address: str | None) -> str | None:
    """Best-effort city extraction from a US-style address: ', City, ST ZIP'."""
    if not address:
        return None
    m = _ADDRESS_CITY_RE.search(address)
    if not m:
        return None
    city = m.group(1).strip()
    city = re.sub(r"\s+", " ", city)
    if len(city) > 40:
        return None
    return city


# ---------------------------------------------------------------------------
# URL variants
# ---------------------------------------------------------------------------
def website_variants(url: str | None) -> list[str]:
    """Generate ordered candidate URLs for reachability probing.

    Order: as-is -> scheme swap -> add/remove www -> bare domain root.
    """
    if not url:
        return []
    cleaned = url.strip()
    if not re.match(r"^https?://", cleaned, re.I):
        cleaned = "https://" + cleaned
    variants: list[str] = []
    try:
        p = urlparse(cleaned)
    except ValueError:
        return [cleaned]

    scheme = p.scheme or "https"
    host = (p.netloc or "").lower()
    path = p.path or ""
    if host.startswith("www."):
        host_no_www = host[4:]
        host_www = host
    else:
        host_no_www = host
        host_www = "www." + host

    def build(sch: str, h: str, pt: str = "") -> str:
        return f"{sch}://{h}{pt}".rstrip("/")

    swapped = "https" if scheme == "http" else "http"
    other_www = host_no_www if host.startswith("www.") else host_www
    variants.append(build(scheme, host, path))  # as-is (original host+path)
    variants.append(build(swapped, host, path))  # scheme swap
    variants.append(build(scheme, other_www, path))  # add / remove www
    variants.append(build(scheme, host_no_www))  # bare root (no www)
    variants.append(build(scheme, host_www))  # bare root (www)

    # de-dup preserving order
    seen = set()
    out = []
    for v in variants:
        if v not in seen:
            seen.add(v)
            out.append(v)
    return out


def root_domain_of(url: str | None) -> str | None:
    if not url:
        return None
    candidate = url.strip()
    if not re.match(r"^[a-z][a-z0-9+.-]*://", candidate, re.I):
        candidate = "https://" + candidate
    try:
        host = urlparse(candidate).netloc.lower()
    except ValueError:
        return None
    host = host.split("@")[-1].split(":")[0]
    if host.startswith("www."):
        host = host[4:]
    return host or None
