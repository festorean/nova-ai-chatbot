"""
Validation and duplicate protection for POST /leads.

Every value is checked here, on the server, whoever sent it: the chat's review
form, the website enquiry form, or an older client. Nothing a model wrote is
trusted: the property is re-read from the canonical catalogue by id, and
consent must be the JSON value true.

Four kinds of request share one schema:
  source "chat"     a viewing request from the chat's form: needs a catalogue
                    property, preferred location, budget, timeline and intent
  source "handoff"  a request to talk to a person: needs timeline and intent;
                    the property is optional
  source "website"  the website enquiry form: name, email and an interest,
                    with the rest optional
  no source         the original 12-field payload, still accepted as before
Name and email are always required; the phone number only by the original
payload. Timeline and intent are fixed choices (services/enquiry_form.py).
"""

import hashlib
import json
import re
import time
from collections import OrderedDict
from datetime import date, datetime, timedelta, timezone
from threading import Lock
from typing import Literal, Optional
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator, model_validator

from services.enquiry_form import INTENTS, TIMELINES
from services.property_comparison import available_records

PROPERTY_ID = re.compile(r"^[A-Z]{2,10}-[0-9]{1,6}$")
EMAIL = re.compile(r"^[^\s@<>()\[\],;:\"]+@[^\s@<>()\[\],;:\"]+\.[A-Za-z]{2,}$")
PHONE_CHARS = re.compile(r"^\+?[0-9 ().\-]+$")
TIME = re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")
MAX_VIEWING_DAYS_AHEAD = 365
# Every consent statement the site has used since versions were recorded. The
# wording itself is CONSENT_TEXT in the website's src/lib/leads.ts: when it
# changes, give it a new version there and add that version here.
CONSENT_VERSIONS = ("2026-12-01",)


def _clean(value):
    """Trim, and turn control characters (line breaks included) into spaces."""
    if isinstance(value, str):
        value = CONTROL.sub(" ", value).strip()
        return value or None
    return value


class LeadRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    full_name: str = Field(min_length=2, max_length=100)
    email: str = Field(min_length=5, max_length=254)
    phone: Optional[str] = Field(default=None, max_length=30)
    property_id: Optional[str] = None
    property_interest: Optional[str] = Field(default=None, max_length=120)
    preferred_location: Optional[str] = Field(default=None, max_length=120)
    budget: Optional[str] = Field(default=None, max_length=100)
    purchase_timeline: Optional[str] = Field(default=None, max_length=100)
    preferred_viewing_date: Optional[date] = None
    preferred_viewing_time: Optional[str] = None
    conversion_summary: Optional[str] = Field(default=None, max_length=2000)
    intent: Optional[str] = None
    source: Optional[Literal["chat", "handoff", "website"]] = None
    # Which consent statement the visitor saw; recorded in Lead Events.
    consent_version: Optional[str] = None
    # Links the enquiry to the chat it came from. Never stored in the sheet.
    conversation_id: Optional[str] = Field(default=None, max_length=64)
    # Strict: only the JSON value true or false, never "yes", 1 or "true".
    consent: StrictBool

    @field_validator(
        "full_name", "email", "phone", "property_id", "property_interest",
        "preferred_location", "budget", "purchase_timeline",
        "preferred_viewing_time", "conversion_summary", "intent",
        "conversation_id", "consent_version", mode="before",
    )
    @classmethod
    def clean_text(cls, value):
        return _clean(value)

    @field_validator("preferred_viewing_date", mode="before")
    @classmethod
    def blank_date(cls, value):
        return _clean(value)

    @field_validator("email")
    @classmethod
    def check_email(cls, value):
        if not EMAIL.match(value):
            raise ValueError("not a valid email address")
        return value

    @field_validator("phone")
    @classmethod
    def check_phone(cls, value):
        if value is None:
            return None
        digits = sum(c.isdigit() for c in value)
        if not PHONE_CHARS.match(value) or not 7 <= digits <= 15:
            raise ValueError("not a valid phone number")
        return value

    @field_validator("consent_version")
    @classmethod
    def check_consent_version(cls, value):
        if value is not None and value not in CONSENT_VERSIONS:
            raise ValueError("not a known consent statement")
        return value

    @field_validator("intent")
    @classmethod
    def check_intent(cls, value):
        if value is not None and value not in INTENTS:
            raise ValueError("not one of the choices")
        return value

    @field_validator("property_id")
    @classmethod
    def check_property(cls, value):
        if value is None:
            return None
        value = value.upper()
        if not PROPERTY_ID.match(value):
            raise ValueError("not a catalogue property id")
        found, _ = available_records([value])
        if not found:
            raise ValueError("no available property with this id")
        return value

    @field_validator("preferred_viewing_date")
    @classmethod
    def check_date(cls, value):
        if value is None:
            return None
        today = datetime.now(timezone.utc).date()
        if value < today:
            raise ValueError("the preferred viewing date is in the past")
        if value > today + timedelta(days=MAX_VIEWING_DAYS_AHEAD):
            raise ValueError("the preferred viewing date is more than a year ahead")
        return value

    @field_validator("preferred_viewing_time")
    @classmethod
    def check_time(cls, value):
        if value is not None and not TIME.match(value):
            raise ValueError("use a 24-hour time such as 14:30")
        return value

    @model_validator(mode="after")
    def required_for_source(self):
        if self.source == "chat":
            required = ("property_id", "preferred_location", "budget", "purchase_timeline", "intent")
        elif self.source == "handoff":
            required = ("purchase_timeline", "intent")
        elif self.source == "website":
            required = ("property_interest",)
        else:  # the original payload: these were always required
            required = ("phone", "property_interest", "preferred_location", "budget", "purchase_timeline")
        missing = [name for name in required if not getattr(self, name)]
        if missing:
            raise ValueError("missing required fields: " + ", ".join(missing))
        # The forms offer fixed choices; only the original payload is free text.
        if self.source and self.purchase_timeline and self.purchase_timeline not in TIMELINES:
            raise ValueError("purchase_timeline is not one of the choices")
        return self


SUMMARY_PREFIX = {
    "chat": "Viewing request from the Nova chat.",
    "handoff": "Asked to talk to a person, from the Nova chat.",
    "website": "Enquiry from the website form.",
}

INTENT_SUMMARY = {
    "buy": "Looking to buy.",
    "rent": "Looking to rent.",
    "other": "Not about buying or renting.",
    "unsure": "Not sure yet whether to buy or rent.",
}


def lead_record(request: LeadRequest) -> dict:
    """The validated request as the sheet's fields. The property's name comes
    from the catalogue, never from the client; a preferred location the visitor
    did not give is left empty, never filled in for them."""
    record = request.model_dump(exclude={"consent", "consent_version", "source", "intent", "conversation_id"})
    # The first status only: after that, staff change it in the sheet.
    record["lead_status"] = "Viewing requested" if request.source == "chat" else "New"
    if request.property_id:
        [listing], _ = available_records([request.property_id])
        record["property_interest"] = listing["title"]
    elif request.source == "handoff":
        record["property_interest"] = "General enquiry"
    if record["preferred_viewing_date"]:
        record["preferred_viewing_date"] = record["preferred_viewing_date"].isoformat()
    # Built only from what was submitted: no AI wrote any of it.
    parts = (SUMMARY_PREFIX.get(request.source), INTENT_SUMMARY.get(request.intent),
             request.conversion_summary)
    record["conversion_summary"] = " ".join(part for part in parts if part)
    return record


# ---- Duplicate protection ---------------------------------------------------
#
# Three checks, from narrowest to widest:
#   1. Idempotency-Key header (a random id per enquiry): a retry with the same
#      key and details gets the first result back; the same key with different
#      details is refused.
#   2. Identical details within RECENT_SECONDS are one enquiry whatever their
#      key, so reloading the page after a lost reply doesn't add a second row.
#   3. The sheet itself: the lead id follows from the key and details (and is
#      reused by 2), and save_lead never appends a row whose id is there.
# 1 and 2 are in memory: lost on restart and not shared between processes.
# A save that failed is forgotten by 1, so the visitor can try again, but 2
# remembers its lead id, because the row may have been written.

IDEMPOTENCY_KEY = re.compile(r"^[A-Za-z0-9-]{8,64}$")
IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60
RECENT_SECONDS = 10 * 60
MAX_ENTRIES = 5000

_PENDING = object()
_by_key: "OrderedDict[str, dict]" = OrderedDict()
_recent: "OrderedDict[str, dict]" = OrderedDict()
_lock = Lock()


def fingerprint(record: dict) -> str:
    return hashlib.sha256(json.dumps(record, sort_keys=True, default=str).encode()).hexdigest()


def lead_id_for(key: str, print_: str) -> str:
    """The same key and details always give the same lead id, so a row already
    written can be recognised in the sheet, even after a restart."""
    return "NOVA-" + hashlib.sha256(f"{key}:{print_}".encode()).hexdigest()[:12].upper()


def _prune(entries: OrderedDict, now: float, ttl: float) -> None:
    while entries:
        oldest = next(iter(entries))
        if now - entries[oldest]["at"] <= ttl and len(entries) <= MAX_ENTRIES:
            break
        del entries[oldest]


def begin(key: Optional[str], print_: str) -> tuple:
    """("new", lead_id) to go ahead and save under that id; ("done", result)
    for a repeat; ("in_progress", None) while an identical enquiry is still
    saving; ("conflict", None) when the key was used for different details."""
    now = time.monotonic()
    with _lock:
        _prune(_by_key, now, IDEMPOTENCY_TTL_SECONDS)
        _prune(_recent, now, RECENT_SECONDS)

        entry = _by_key.get(key) if key else None
        if entry is not None:
            if entry["print"] != print_:
                return "conflict", None
            if entry["result"] is _PENDING:
                return "in_progress", None
            return "done", entry["result"]

        recent = _recent.get(print_)
        if recent is not None:
            if recent["result"] is _PENDING:
                return "in_progress", None
            if recent["result"] is not None:
                return "done", recent["result"]
            lead_id = recent["lead_id"]  # tried before, outcome unknown
            recent["result"] = _PENDING
        else:
            lead_id = lead_id_for(key or str(uuid4()), print_)
            _recent[print_] = {"lead_id": lead_id, "result": _PENDING, "at": now}
        if key:
            _by_key[key] = {"print": print_, "result": _PENDING, "at": now}
        return "new", lead_id


def finish(key: Optional[str], print_: str, result: Optional[dict]) -> None:
    """Record the saved result; None means the save failed, and may be retried."""
    with _lock:
        if print_ in _recent:
            _recent[print_]["result"] = result
        if key and result is None:
            _by_key.pop(key, None)
        elif key and key in _by_key:
            _by_key[key]["result"] = result


def clear() -> None:
    with _lock:
        _by_key.clear()
        _recent.clear()
