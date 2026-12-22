"""Stage 6: DELIVER — write CSV + XLSX and (optionally) email a link."""
from __future__ import annotations

import csv
import os
from typing import Any

import httpx
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from app.config import Settings

# cells that would be evaluated as formulas by Excel/LibreOffice
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _retryable(exc: BaseException) -> bool:
    """Retry only on timeouts/connection errors and 5xx responses."""
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code >= 500
    return isinstance(exc, httpx.TransportError)

OUTPUT_ROOT = os.path.join(os.getcwd(), "data", "outputs")
COLUMNS = [
    "position",
    "name",
    "phone",
    "email",
    "rating",
    "reviews",
    "city",
    "state",
    "website",
    "website_status",
    "verification_notes",
    "google_listing_url",
    "score",
]


def _safe_cell(value: Any) -> Any:
    """Neutralize spreadsheet formula injection from scraped text.

    Values starting with =, +, -, @, tab or CR would be executed by Excel /
    LibreOffice when the file is opened; prefix them with a quote so they are
    rendered as plain text. Numbers pass through untouched.
    """
    if isinstance(value, str) and value.startswith(_FORMULA_PREFIXES):
        return "'" + value
    return value


def _row(lead: dict[str, Any], position: int) -> dict[str, Any]:
    verification = lead.get("verification") or {}
    notes = verification.get("notes") or []
    return {
        "position": position,
        "name": _safe_cell(lead.get("name") or ""),
        "phone": _safe_cell(lead.get("phone") or ""),
        "email": _safe_cell(lead.get("email") or ""),
        "rating": lead.get("rating") if lead.get("rating") is not None else "",
        "reviews": lead.get("reviews") if lead.get("reviews") is not None else "",
        "city": _safe_cell(lead.get("city") or ""),
        "state": _safe_cell(lead.get("state") or ""),
        "website": _safe_cell(lead.get("website") or ""),
        "website_status": verification.get("website_status", ""),
        "verification_notes": _safe_cell("; ".join(str(n) for n in notes)),
        "google_listing_url": _safe_cell(lead.get("google_listing_url") or ""),
        "score": lead.get("score") if lead.get("score") is not None else "",
    }


def write_outputs(job_id: str, leads: list[dict[str, Any]], settings: Settings) -> str:
    out_dir = os.path.abspath(os.path.join(OUTPUT_ROOT, str(job_id)))
    os.makedirs(out_dir, exist_ok=True)

    rows = [_row(lead, i + 1) for i, lead in enumerate(leads)]

    # CSV (utf-8-sig so Excel reads accents correctly)
    csv_path = os.path.join(out_dir, "leads.csv")
    with open(csv_path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)

    # XLSX
    xlsx_path = os.path.join(out_dir, "leads.xlsx")
    wb = Workbook()
    ws = wb.active
    ws.title = "Leads"
    header_fill = PatternFill("solid", fgColor="1F4E78")
    header_font = Font(bold=True, color="FFFFFF")
    ws.append(COLUMNS)
    for col in range(1, len(COLUMNS) + 1):
        cell = ws.cell(row=1, column=col)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(vertical="center")
    for r in rows:
        ws.append([r[c] for c in COLUMNS])
    ws.freeze_panes = "A2"
    last_col = get_column_letter(len(COLUMNS))
    ws.auto_filter.ref = f"A1:{last_col}{len(rows) + 1}"
    wb.save(xlsx_path)

    return out_dir


@retry(
    retry=retry_if_exception(_retryable),
    stop=stop_after_attempt(3),
    wait=wait_exponential(multiplier=1, min=1, max=8),
    reraise=True,
)
async def _post_resend(payload: dict, api_key: str) -> int:
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.post(
            "https://api.resend.com/emails",
            json=payload,
            headers={"Authorization": f"Bearer {api_key}"},
        )
        resp.raise_for_status()
        return resp.status_code


async def email_ready(user_email: str, job_id: str, settings: Settings) -> bool:
    if not settings.resend_api_key:
        return False
    path = f"/api/v1/jobs/{job_id}/download?format=xlsx"
    base = settings.public_base_url.rstrip("/")
    url = f"{base}{path}" if base else path
    payload = {
        "from": f"Leads <{settings.from_email}>",
        "to": [user_email],
        "subject": "Your lead list is ready",
        "html": (
            "<p>Your lead list has been generated.</p>"
            f'<p><a href="{url}">Download your leads (XLSX)</a></p>'
        ),
    }
    try:
        await _post_resend(payload, settings.resend_api_key)
        return True
    except Exception:  # noqa: BLE001 — email is best-effort
        return False
