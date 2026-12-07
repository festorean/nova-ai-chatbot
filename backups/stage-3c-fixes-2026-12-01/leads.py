"""
Validation and duplicate protection for POST /leads.

Every value is checked here, on the server, whoever sent it: the chat's review
form, the website enquiry form, or an older client. Nothing a model wrote is
trusted: the property is re-read from the canonical catalogue by id, and
consent must be the JSON value true.

Three kinds of request share one schema:
  source "chat"     a viewing request from the chat's review form: needs a
                    catalogue property, preferred location, budget and
                    purchase timeline
  source "website"  the website enquiry form: name, email and phone, with the
                    rest optional
  no source         the original 12-field payload, still accepted as before
"""

import hashlib
import json
import re
import time
from collections import OrderedDict
from datetime import date, datetime, timedelta, timezone
from threading import Lock
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator, model_validator

from services.property_comparison import available_records

PROPERTY_ID = re.compile(r"^[A-Z]{2,10}-[0-9]{1,6}$")
EMAIL = re.compile(r"^[^\s@<>()\[\],;:\"]+@[^\s@<>()\[\],;:\"]+\.[A-Za-z]{2,}$")
PHONE_CHARS = re.compile(r"^\+?[0-9 ().\-]+$")
TIME = re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")
MAX_VIEWING_DAYS_AHEAD = 365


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
    phone: str = Field(min_length=7, max_length=30)
    property_id: Optional[str] = None
    property_interest: Optional[str] = Field(default=None, max_length=120)
    preferred_location: Optional[str] = Field(default=None, max_length=120)
    budget: Optional[str] = Field(default=None, max_length=100)
    purchase_timeline: Optional[str] = Field(default=None, max_length=100)
    preferred_viewing_date: Optional[date] = None
    preferred_viewing_time: Optional[str] = None
    conversion_summary: Optional[str] = Field(default=None, max_length=2000)
    source: Optional[Literal["chat", "website"]] = None
    # Strict: only the JSON value true or false, never "yes", 1 or "true".
    consent: StrictBool

    @field_validator(
        "full_name", "email", "phone", "property_id", "property_interest",
        "preferred_location", "budget", "purchase_timeline",
        "preferred_viewing_time", "conversion_summary", mode="before",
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
        digits = sum(c.isdigit() for c in value)
        if not PHONE_CHARS.match(value) or not 7 <= digits <= 15:
            raise ValueError("not a valid phone number")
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
            required = ("property_id", "preferred_location", "budget", "purchase_timeline")
        elif self.source == "website":
            required = ("property_interest",)
        else:  # the original payload: these four were always required
            required = ("property_interest", "preferred_location", "budget", "purchase_timeline")
        missing = [name for name in required if not getattr(self, name)]
        if missing:
            raise ValueError("missing required fields: " + ", ".join(missing))
        return self


SUMMARY_PREFIX = {
    "chat": "Viewing request from the Nova chat.",
    "website": "Enquiry from the website form.",
}


def lead_record(request: LeadRequest) -> dict:
    """The validated request as the sheet's fields. The property's name comes
    from the catalogue, never from the client; a preferred location the visitor
    did not give is left empty, never filled in for them."""
    record = request.model_dump(exclude={"consent", "source"})
    if request.property_id:
        [listing], _ = available_records([request.property_id])
        record["property_interest"] = listing["title"]
    if record["preferred_viewing_date"]:
        record["preferred_viewing_date"] = record["preferred_viewing_date"].isoformat()
    prefix = SUMMARY_PREFIX.get(request.source)
    summary = request.conversion_summary or ""
    record["conversion_summary"] = f"{prefix} {summary}".strip() if prefix else summary
    return record


# ---- Duplicate protection ---------------------------------------------------
#
# A client sends an Idempotency-Key header (a random id per enquiry). The first
# request with a key saves the lead; a retry with the same key and the same
# details gets the first result back without saving again; the same key with
# different details is refused. A key whose save failed may be retried.
# This record is in memory, so the sheet is the second check: the lead id
# follows from the key and details (lead_id_for), and save_lead never appends a
# row whose id is already there.

IDEMPOTENCY_KEY = re.compile(r"^[A-Za-z0-9-]{8,64}$")
IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60
MAX_IDEMPOTENCY_KEYS = 5000

_PENDING = object()
_requests: "OrderedDict[str, dict]" = OrderedDict()
_requests_lock = Lock()


def fingerprint(record: dict) -> str:
    return hashlib.sha256(json.dumps(record, sort_keys=True, default=str).encode()).hexdigest()


def lead_id_for(key: str, print_: str) -> str:
    """The lead id of one enquiry: the same key and details always give the
    same id, so save_lead can see in the sheet itself that a row was already
    written, even after a lost reply or a server restart."""
    return "NOVA-" + hashlib.sha256(f"{key}:{print_}".encode()).hexdigest()[:12].upper()


def _prune(now: float) -> None:
    while _requests:
        key, entry = next(iter(_requests.items()))
        if now - entry["at"] <= IDEMPOTENCY_TTL_SECONDS and len(_requests) <= MAX_IDEMPOTENCY_KEYS:
            break
        del _requests[key]


def begin(key: str, print_: str) -> tuple[str, Optional[dict]]:
    """("new", None) to go ahead and save; ("done", result) for a repeat;
    ("in_progress", None) while the first request is still saving;
    ("conflict", None) when the key was used for different details."""
    now = time.monotonic()
    with _requests_lock:
        _prune(now)
        entry = _requests.get(key)
        if entry is None:
            _requests[key] = {"print": print_, "result": _PENDING, "at": now}
            return "new", None
        if entry["print"] != print_:
            return "conflict", None
        if entry["result"] is _PENDING:
            return "in_progress", None
        return "done", entry["result"]


def finish(key: str, result: Optional[dict]) -> None:
    """Record the saved result, or forget the key after a failure so the
    visitor can try again."""
    with _requests_lock:
        if result is None:
            _requests.pop(key, None)
        elif key in _requests:
            _requests[key]["result"] = result


def clear() -> None:
    with _requests_lock:
        _requests.clear()
