"""DELIVER: spreadsheet formula-injection safety and file outputs."""
from __future__ import annotations

import csv

from app.config import get_settings
from app.services import deliver
from app.services.deliver import _safe_cell


def test_safe_cell_neutralizes_formula_prefixes():
    assert _safe_cell("=cmd|'/c calc'!A1") == "'=cmd|'/c calc'!A1"
    assert _safe_cell("+92 300 1234") == "'+92 300 1234"
    assert _safe_cell("@SUM(A1)") == "'@SUM(A1)"
    assert _safe_cell("-2 + 3") == "'-2 + 3"
    # plain text and numbers pass through
    assert _safe_cell("Baker Lahore") == "Baker Lahore"
    assert _safe_cell(4.5) == 4.5
    assert _safe_cell(12) == 12
    assert _safe_cell("") == ""


def test_write_outputs_csv_neutralizes_injection(tmp_path, monkeypatch):
    monkeypatch.setattr(deliver, "OUTPUT_ROOT", str(tmp_path))
    leads = [
        {
            "name": "=HYPERLINK(\"http://evil\",\"click\")",
            "phone": "+92 300 1234567",
            "email": "a@b.example",
            "rating": 4.5,
            "reviews": 10,
            "city": "Lahore",
            "state": "PB",
            "website": "",
            "google_listing_url": "https://www.google.com/maps/place/?q=place_id:x",
            "score": 9.1,
            "verification": {"website_status": "NO_SITE", "notes": ["no website"]},
        }
    ]
    out = deliver.write_outputs("inj-job", leads, get_settings())
    with open(f"{out}/leads.csv", encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    assert rows[0]["name"].startswith("'=")  # rendered as text, not a formula
    assert rows[0]["phone"].startswith("'+")
    assert rows[0]["rating"] == "4.5"  # numbers untouched


def test_write_outputs_xlsx_exists_and_is_zip(tmp_path, monkeypatch):
    monkeypatch.setattr(deliver, "OUTPUT_ROOT", str(tmp_path))
    out = deliver.write_outputs(
        "x",
        [{"name": "Plain", "verification": {}, "google_listing_url": ""}],
        get_settings(),
    )
    with open(f"{out}/leads.xlsx", "rb") as f:
        assert f.read(2) == b"PK"
