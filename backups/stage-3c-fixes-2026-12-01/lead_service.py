"""
Lead storage in Google Sheets.

The sheet's first row holds the column headers. The original 12 columns are
kept exactly as they are; Stage 3C appends three approved columns after them:

    1  Lead ID              6  Property Interest     11  Conversion Summary
    2  Date Created         7  Preferred Location    12  Consent
    3  Full Name            8  Budget                13  Property ID
    4  Email                9  Purchase Timeline     14  Preferred Viewing Date
    5  Phone No            10  Lead Status           15  Preferred Viewing Time

Nothing here changes the sheet on its own. A lead is only saved when the
header row is exactly these 15 columns; otherwise saving stops with
SheetSchemaError and the sheet is left untouched. Adding the three headers is
a separate, explicit step: scripts/migrate_sheet_headers.py (a dry run unless
given --apply), which uses migrate_headers() below.
"""

import os
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from uuid import uuid4

import gspread
from dotenv import load_dotenv

# Load configuration from backend/.env (this file lives in backend/services/)
BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

SHEET_ID = os.getenv("GOOGLE_SHEET_ID")
CREDENTIALS_FILE = os.getenv("GOOGLE_SERVICE_ACCOUNT_FILE")

if not SHEET_ID or not CREDENTIALS_FILE:
    raise ValueError("Google Sheets configuration is missing.")

CREDENTIALS_PATH = BASE_DIR / CREDENTIALS_FILE

# Authenticate and connect
client = gspread.service_account(
    filename=str(CREDENTIALS_PATH)
)

spreadsheet = client.open_by_key(SHEET_ID)
worksheet = spreadsheet.sheet1

ORIGINAL_HEADERS = (
    "Lead ID", "Date Created", "Full Name", "Email", "Phone No",
    "Property Interest", "Preferred Location", "Budget", "Purchase Timeline",
    "Lead Status", "Conversion Summary", "Consent",
)
VIEWING_HEADERS = ("Property ID", "Preferred Viewing Date", "Preferred Viewing Time")
EXPECTED_HEADERS = ORIGINAL_HEADERS + VIEWING_HEADERS


class SheetSchemaError(Exception):
    """The header row is not the expected 15 columns, so nothing was saved."""


def check_headers(row: list) -> dict:
    """Compare a header row with the expected columns. Never changes anything.

    Returns {"state": ..., "missing": [...], "problems": [...]}, where state is
      "ready"            all 15 headers, in order
      "needs_migration"  the original 12 are correct and some or all of the 3
                         new headers are missing from the end (safe to append)
      "unexpected"       anything else: stop and report, never guess
    """
    cells = [str(c).strip() for c in row]
    while cells and cells[-1] == "":
        cells.pop()

    problems = []
    for index, expected in enumerate(ORIGINAL_HEADERS):
        found = cells[index] if index < len(cells) else ""
        if found != expected:
            problems.append(f"column {index + 1}: expected '{expected}', found '{found or '(empty)'}'")
    if problems:
        return {"state": "unexpected", "missing": [], "problems": problems}

    extra = cells[len(ORIGINAL_HEADERS):]
    if extra == list(VIEWING_HEADERS):
        return {"state": "ready", "missing": [], "problems": []}
    if extra == list(VIEWING_HEADERS[: len(extra)]):
        return {"state": "needs_migration", "missing": list(VIEWING_HEADERS[len(extra):]), "problems": []}

    for name in VIEWING_HEADERS:
        if extra.count(name) > 1:
            problems.append(f"'{name}' appears {extra.count(name)} times")
    for offset, found in enumerate(extra):
        column = len(ORIGINAL_HEADERS) + offset + 1
        expected = VIEWING_HEADERS[offset] if offset < len(VIEWING_HEADERS) else None
        if found != expected:
            problems.append(
                f"column {column}: expected '{expected}', found '{found or '(empty)'}'"
                if expected else f"column {column}: unexpected extra header '{found}'"
            )
    return {"state": "unexpected", "missing": [], "problems": problems}


def migrate_headers(sheet, apply: bool = False) -> dict:
    """Append whichever of the three new headers are missing, after the
    original 12. With apply=False (the default) it only reports what it would
    do. It never renames, reorders, overwrites or duplicates a header: if the
    row is not the original 12 plus a correct prefix of the new 3, it changes
    nothing and reports why."""
    report = check_headers(sheet.row_values(1))
    report["applied"] = []
    if report["state"] != "needs_migration" or not apply:
        return report

    first_new = len(EXPECTED_HEADERS) - len(report["missing"]) + 1
    for offset, name in enumerate(report["missing"]):
        sheet.update_cell(1, first_new + offset, name)
        report["applied"].append(name)

    after = check_headers(sheet.row_values(1))
    report["state_after"] = after["state"]
    return report


# The header row is checked before the first save, and again after any
# failure, so a sheet edited while the server runs is noticed.
_headers_ready = False
_headers_lock = Lock()


def _require_headers() -> None:
    global _headers_ready
    if _headers_ready:
        return
    with _headers_lock:
        if _headers_ready:
            return
        report = check_headers(worksheet.row_values(1))
        if report["state"] != "ready":
            detail = "; ".join(report["problems"]) or (
                "missing headers: " + ", ".join(report["missing"])
            )
            raise SheetSchemaError(f"Lead sheet header row is {report['state']}: {detail}")
        _headers_ready = True


def reset_header_check() -> None:
    global _headers_ready
    _headers_ready = False


def build_row(lead: dict, lead_id: str, created_at: str) -> list:
    """The 15 cells of one lead, in the header order above."""
    return [
        lead_id,
        created_at,
        lead["full_name"],
        lead["email"],
        lead["phone"],
        lead.get("property_interest") or "",
        lead.get("preferred_location") or "",
        lead.get("budget") or "",
        lead.get("purchase_timeline") or "",
        "New",
        lead.get("conversion_summary") or "",
        "Yes",  # only ever saved after explicit consent
        lead.get("property_id") or "",
        lead.get("preferred_viewing_date") or "",
        lead.get("preferred_viewing_time") or "",
    ]


def save_lead(lead: dict, lead_id: str | None = None) -> dict:
    """Save one validated, consented lead as a new row.

    With a lead_id (derived from the enquiry's idempotency key), the id column
    is checked first: if the row is already there, an earlier attempt did save
    it, and nothing is appended again.

    RAW input: every value is stored exactly as typed. Google Sheets does not
    interpret it, so "+971 50…" stays a phone number and text starting with
    "=" can never run as a formula.
    """
    try:
        _require_headers()
    except SheetSchemaError:
        reset_header_check()
        raise

    created_at = datetime.now(timezone.utc).isoformat()

    try:
        if lead_id and lead_id in worksheet.col_values(1):
            return {
                "success": True,
                "lead_id": lead_id,
                "message": "Lead successfully saved."
            }
        lead_id = lead_id or f"NOVA-{uuid4().hex[:8].upper()}"
        worksheet.append_row(build_row(lead, lead_id, created_at), value_input_option="RAW")
    except Exception:
        reset_header_check()
        raise

    return {
        "success": True,
        "lead_id": lead_id,
        "message": "Lead successfully saved."
    }
