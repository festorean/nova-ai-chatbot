"""
One-time setup of the spreadsheet for Stage 3D, Phase 2.

    cd backend
    venv\\Scripts\\python -m scripts.setup_lead_events            (dry run: reports only)
    venv\\Scripts\\python -m scripts.setup_lead_events --apply    (makes the changes)

With --apply it makes only the missing changes among these:
  - a new last tab, "Lead Events", with 6 headers and a frozen first row
  - a dropdown for Event Type there, and for Lead Status on the lead tab
    (a suggestion: other text gets a warning, not a refusal)
  - a warning, not a lock, before anyone edits the header rows, or the Lead
    ID, Date Created, Consent and Property ID columns
  - spare blank rows at the end of the lead tab, so the dropdown covers them

No lead row, header or existing value is changed, and no customer details are
read. It asks Google for tab names, the first rows and formatting rules only.
All changes are sent together: either all of them happen or none. Anything
unexpected stops it, with nothing changed. Running it again is harmless.
"""

import sys

from services.lead_events import APP_EVENTS, EVENT_HEADERS, STAFF_EVENTS, TAB
from services.lead_service import EXPECTED_HEADERS, spreadsheet, worksheet

STATUSES = (
    "New", "Viewing requested", "Needs follow-up", "Contacted", "Viewing confirmed",
    "Qualified", "Converted", "Closed", "Not interested",
)
NEW_TAB_ID = 730216
SPARE_ROWS_TO = 500
MARK = "Nova: "  # starts every protection this script adds

FIELDS = (
    "sheets(properties(sheetId,title,index,gridProperties),"
    "protectedRanges(description),"
    "data(startRow,startColumn,rowData(values(dataValidation))))"
)


def _cells(row: list) -> list[str]:
    cells = [str(c).strip() for c in row]
    while cells and not cells[-1]:
        cells.pop()
    return cells


def _has_dropdown(sheet: dict) -> bool:
    return any(
        "dataValidation" in value
        for data in sheet.get("data", [])
        for row in data.get("rowData", [])
        for value in row.get("values", [])
    )


def _dropdown(sheet_id: int, column: int, choices) -> dict:
    return {"setDataValidation": {
        "range": {"sheetId": sheet_id, "startRowIndex": 1,
                  "startColumnIndex": column, "endColumnIndex": column + 1},
        "rule": {
            "condition": {"type": "ONE_OF_LIST",
                          "values": [{"userEnteredValue": c} for c in choices]},
            "strict": False,
            "showCustomUi": True,
        },
    }}


def _warn(name: str, range_: dict) -> dict:
    return {"addProtectedRange": {"protectedRange": {
        "range": range_, "description": MARK + name, "warningOnly": True,
    }}}


def plan(lead_id: int, lead_header: list, events_header: list | None, metadata: dict) -> dict:
    """What is missing. {"problems": [...], "changes": [...], "requests": [...]}"""
    problems, changes, requests = [], [], []
    sheets = {s["properties"]["sheetId"]: s for s in metadata["sheets"]}
    by_title = {s["properties"]["title"]: s for s in metadata["sheets"]}
    lead = sheets[lead_id]

    if tuple(_cells(lead_header)) != EXPECTED_HEADERS:
        problems.append("the lead tab's header row is not the expected 15 columns")

    existing = by_title.get(TAB)
    header_needed = existing is None
    if existing is None:
        if NEW_TAB_ID in sheets:
            problems.append("the id for the new tab is already in use")
        events_id = NEW_TAB_ID
        changes.append(f'add a last tab "{TAB}" with {len(EVENT_HEADERS)} headers')
        requests.append({"addSheet": {"properties": {
            "sheetId": events_id, "title": TAB, "index": len(metadata["sheets"]),
            "gridProperties": {"rowCount": 1000, "columnCount": len(EVENT_HEADERS), "frozenRowCount": 1},
        }}})
    else:
        events_id = existing["properties"]["sheetId"]
        found = _cells(events_header or [])
        if not found:
            problems.append(f'a tab "{TAB}" exists without headers: delete it if it is empty, then run this again')
        elif tuple(found) != EVENT_HEADERS:
            problems.append(f'the "{TAB}" tab has a different header row')
    if header_needed:
        requests.append({"updateCells": {
            "start": {"sheetId": events_id, "rowIndex": 0, "columnIndex": 0},
            "rows": [{"values": [{"userEnteredValue": {"stringValue": h}} for h in EVENT_HEADERS]}],
            "fields": "userEnteredValue",
        }})

    rows = lead["properties"]["gridProperties"]["rowCount"]
    if rows < SPARE_ROWS_TO:
        changes.append(f"add blank rows at the end of the lead tab ({rows} to {SPARE_ROWS_TO})")
        requests.append({"appendDimension": {
            "sheetId": lead_id, "dimension": "ROWS", "length": SPARE_ROWS_TO - rows,
        }})

    if not _has_dropdown(lead):
        changes.append("add a Lead Status dropdown (column J)")
        requests.append(_dropdown(lead_id, EXPECTED_HEADERS.index("Lead Status"), STATUSES))
    if existing is None or not _has_dropdown(existing):
        changes.append("add an Event Type dropdown on the new tab")
        requests.append(_dropdown(events_id, EVENT_HEADERS.index("Event Type"), APP_EVENTS + STAFF_EVENTS))

    def warn(sheet, sheet_id, name, range_):
        done = {p.get("description") for p in (sheet or {}).get("protectedRanges", [])}
        if MARK + name not in done:
            changes.append(f"warn before edits: {name}")
            requests.append(_warn(name, {"sheetId": sheet_id, **range_}))

    header_row = {"startRowIndex": 0, "endRowIndex": 1}
    warn(lead, lead_id, "lead header row", header_row)
    for name in ("Lead ID", "Date Created", "Consent", "Property ID"):
        column = EXPECTED_HEADERS.index(name)
        warn(lead, lead_id, f"{name} column",
             {"startRowIndex": 1, "startColumnIndex": column, "endColumnIndex": column + 1})
    warn(existing, events_id, "Lead Events header row", header_row)

    if problems:
        return {"problems": problems, "changes": [], "requests": []}
    return {"problems": [], "changes": changes, "requests": requests}


def read_state() -> dict:
    titles = [s["properties"]["title"] for s in spreadsheet.fetch_sheet_metadata()["sheets"]]
    # Only the two dropdown columns' rules are asked for, never any values.
    ranges = [f"'{worksheet.title}'!J2:J"]
    if TAB in titles:
        ranges.append(f"'{TAB}'!D2:D")
    metadata = spreadsheet.fetch_sheet_metadata(params={"fields": FIELDS, "ranges": ranges})
    if TAB not in titles:
        # Asking for ranges leaves out the other tabs: needed only for counting.
        known = {s["properties"]["title"] for s in metadata["sheets"]}
        metadata["sheets"] += [
            s for s in spreadsheet.fetch_sheet_metadata()["sheets"] if s["properties"]["title"] not in known
        ]
    events_header = spreadsheet.worksheet(TAB).row_values(1) if TAB in titles else None
    return plan(worksheet.id, worksheet.row_values(1), events_header, metadata)


def main(argv: list[str]) -> int:
    report = read_state()
    if report["problems"]:
        print("STOPPED: nothing was changed.")
        for problem in report["problems"]:
            print("  -", problem)
        return 2
    if not report["changes"]:
        print("Everything is already set up. Nothing to do.")
        return 0
    if "--apply" not in argv:
        print("Dry run. These changes would be made:")
        for change in report["changes"]:
            print("  +", change)
        print("Run again with --apply to make them.")
        return 0
    spreadsheet.batch_update({"requests": report["requests"]})
    print("Done:")
    for change in report["changes"]:
        print("  +", change)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
