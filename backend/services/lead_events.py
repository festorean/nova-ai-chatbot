"""
The "Lead Events" tab: what happened to each enquiry, and its priority.

It only ever gains rows, and the app writes only three kinds: the enquiry was
saved, which consent wording was agreed to, and the priority. Everything else
(status changes, notes, follow-ups) is added by the person who works in the
sheet. The app never edits or deletes a row in either tab.

No contact details, budget or message are copied here: only the Lead ID.

Events are written after the visitor has had their answer. A problem here
never affects the enquiry, which is already saved: the events wait in memory
(lost on restart) and are tried again with the next enquiry.
"""

from collections import OrderedDict
from datetime import date, datetime, timedelta, timezone
from threading import Lock

from services import lead_service

TAB = "Lead Events"
EVENT_HEADERS = ("Event ID", "Lead ID", "Time", "Event Type", "Actor", "Detail")
APP_EVENTS = ("Lead saved", "Consent recorded", "Priority rated")
STAFF_EVENTS = ("Acknowledged", "Status changed", "Follow-up set", "Note")
ACTOR = "Nova (automatic)"
MAX_PENDING = 500

SOURCE_NAMES = {
    "chat": "Viewing request from the chat",
    "handoff": "Request to talk to a person from the chat",
    "website": "Website enquiry",
    None: "Original enquiry form",
}

# ---- Priority ---------------------------------------------------------------
#
# Fixed rules on what the visitor did and chose. Budget, wording and tone play
# no part. Never shown to the visitor.

SOON_DAYS = 14


def rate(request, today: date | None = None) -> tuple[str, str]:
    """(priority, reason) for a validated LeadRequest."""
    today = today or datetime.now(timezone.utc).date()
    timeline = request.purchase_timeline
    asked = {"chat": "asked for a viewing", "handoff": "asked for a person"}.get(request.source)
    viewing_soon = (
        request.preferred_viewing_date is not None
        and request.preferred_viewing_date <= today + timedelta(days=SOON_DAYS)
    )

    if asked:
        reasons = [asked]
        if timeline == "Within 3 months":
            reasons.append("timeline within 3 months")
        if viewing_soon:
            reasons.append(f"viewing date within {SOON_DAYS} days")
        return ("High" if len(reasons) > 1 else "Medium"), "; ".join(reasons)
    if request.property_id and timeline in ("Within 3 months", "3 to 6 months"):
        return "Medium", f"chose a listing; timeline {timeline[0].lower()}{timeline[1:]}"
    if timeline in ("6 to 12 months", "More than a year", "Just exploring"):
        return "Low", f"timeline: {timeline[0].lower()}{timeline[1:]}; no viewing or person requested"
    return "Not rated", "not enough information"


# ---- Events -----------------------------------------------------------------

def events_for(request, lead_id: str, at: datetime | None = None) -> list[list[str]]:
    """The rows for a newly saved enquiry. Ids follow from the lead id, so a
    row already written is recognised and never written twice."""
    time = (at or datetime.now(timezone.utc)).isoformat(timespec="seconds")
    saved = SOURCE_NAMES[request.source]
    if request.property_id:
        saved += f"; {request.property_id}"
    level, reason = rate(request)
    details = (
        ("SAVED", saved),
        ("CONSENT", f"Wording {request.consent_version or 'version not stated'}"),
        ("PRIORITY", f"{level}: {reason}"),
    )
    return [
        [f"{lead_id}-{suffix}", lead_id, time, event_type, ACTOR, detail]
        for event_type, (suffix, detail) in zip(APP_EVENTS, details)
    ]


_pending: "OrderedDict[str, list[str]]" = OrderedDict()
_pending_lock = Lock()
_write_lock = Lock()  # one writer at a time
_tab = None


class EventsNotReady(Exception):
    """The Lead Events tab is missing or its header row is not as expected."""


def _open_tab():
    global _tab
    if _tab is None:
        _tab = lead_service.spreadsheet.worksheet(TAB)
    return _tab


def _write(rows: list[list[str]]) -> None:
    tab = _open_tab()
    header, ids = tab.batch_get(["1:1", "A2:A"])
    found = [str(c).strip() for c in (header[0] if header else [])]
    while found and not found[-1]:
        found.pop()
    if tuple(found) != EVENT_HEADERS:
        raise EventsNotReady("unexpected header row")
    known = {cells[0] for cells in ids if cells}
    new = [row for row in rows if row[0] not in known]
    if new:
        tab.append_rows(new, value_input_option="RAW", table_range="A1:F1")


def record(rows: list[list[str]]) -> bool:
    """Write these events, and any still waiting. Never raises."""
    global _tab
    with _pending_lock:
        for row in rows:
            _pending[row[0]] = row
        while len(_pending) > MAX_PENDING:
            _pending.popitem(last=False)
    with _write_lock:
        with _pending_lock:
            batch = list(_pending.values())
        if not batch:
            return True
        try:
            _write(batch)
        except Exception as error:
            _tab = None  # it may have been created, renamed or replaced
            # The error's type only.
            print(f"Lead events not written ({type(error).__name__}); {len(batch)} waiting. "
                  "If the tab is not set up, run scripts.setup_lead_events.")
            return False
        with _pending_lock:
            for row in batch:
                _pending.pop(row[0], None)
        return True


def clear() -> None:
    global _tab
    with _pending_lock:
        _pending.clear()
    _tab = None
