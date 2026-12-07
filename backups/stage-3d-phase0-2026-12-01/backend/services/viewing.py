"""
The chat's viewing-request step (Stage 3C).

Nova can only PREPARE a viewing request: its prepare_viewing_request tool puts
a review form in front of the visitor, filled with the details the visitor
gave. It cannot save anything and cannot record consent. Saving happens only
when the visitor ticks the consent box and presses Submit in that form, which
posts to /leads, where everything is validated again.

The tool's result tells the model only what is missing: the visitor's details
are not echoed back into the conversation.
"""

import json
import re
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from services.property_comparison import available_records

PROPERTY_ID = re.compile(r"^[A-Z]{2,10}-[0-9]{1,6}$")
EMAIL = re.compile(r"^[^\s@<>()\[\],;:\"]+@[^\s@<>()\[\],;:\"]+\.[A-Za-z]{2,}$")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME = re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$")

FIELDS = (
    "full_name", "email", "phone", "preferred_location", "budget",
    "purchase_timeline", "preferred_viewing_date", "preferred_viewing_time",
)
REQUIRED = ("full_name", "email", "phone", "preferred_location", "budget", "purchase_timeline")

PREPARE_VIEWING_REQUEST_TOOL = {
    "type": "function",
    "function": {
        "name": "prepare_viewing_request",
        "description": (
            "Show the visitor a viewing-request review form for one listing, "
            "filled with the details THEY gave in this conversation. It does "
            "not submit or save anything: the visitor checks the form, ticks "
            "consent and submits it themselves. Pass only details the visitor "
            "stated; leave out anything they did not give."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "property_id": {"type": "string", "description": "Catalogue id, e.g. 'NOVA-005'."},
                "full_name": {"type": "string"},
                "email": {"type": "string"},
                "phone": {"type": "string"},
                "preferred_location": {"type": "string"},
                "budget": {"type": "string", "description": "As the visitor said it, with currency."},
                "purchase_timeline": {"type": "string"},
                "preferred_viewing_date": {"type": "string", "description": "YYYY-MM-DD"},
                "preferred_viewing_time": {"type": "string", "description": "24-hour HH:MM"},
            },
            "required": ["property_id"],
            "additionalProperties": False,
        },
    },
}


class ViewingArguments(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    property_id: str = Field(max_length=20)
    full_name: Optional[str] = Field(default=None, max_length=100)
    email: Optional[str] = Field(default=None, max_length=254)
    phone: Optional[str] = Field(default=None, max_length=30)
    preferred_location: Optional[str] = Field(default=None, max_length=120)
    budget: Optional[str] = Field(default=None, max_length=100)
    purchase_timeline: Optional[str] = Field(default=None, max_length=100)
    preferred_viewing_date: Optional[str] = Field(default=None, max_length=10)
    preferred_viewing_time: Optional[str] = Field(default=None, max_length=5)

    @field_validator("*", mode="before")
    @classmethod
    def blank_is_missing(cls, value):
        if isinstance(value, str):
            value = re.sub(r"[\x00-\x1f\x7f]", " ", value).strip()
            return value or None
        return value

    @field_validator("property_id")
    @classmethod
    def upper_id(cls, value):
        value = value.upper()
        if not PROPERTY_ID.match(value):
            raise ValueError("not a catalogue id such as NOVA-001")
        return value


def _prefill(arguments: ViewingArguments) -> tuple[dict, list[str]]:
    """The details safe to pre-fill the form with, and the names of any that
    were left out because they don't look right (the visitor fixes them in the
    form; the server checks everything again on submit)."""
    fields = {name: getattr(arguments, name) for name in FIELDS}
    dropped = []
    checks = {
        "email": lambda v: EMAIL.match(v),
        "phone": lambda v: 7 <= sum(c.isdigit() for c in v) <= 15,
        "preferred_viewing_date": lambda v: DATE.match(v),
        "preferred_viewing_time": lambda v: TIME.match(v),
        "full_name": lambda v: len(v) >= 2,
    }
    for name, ok in checks.items():
        if fields[name] and not ok(fields[name]):
            fields[name] = None
            dropped.append(name)
    return fields, dropped


def run_prepare_viewing_request(arguments: ViewingArguments) -> dict:
    found, _ = available_records([arguments.property_id])
    if not found:
        return {
            "error": f"{arguments.property_id} is not an available listing. Ask the visitor which listing they mean.",
        }
    fields, dropped = _prefill(arguments)
    missing = [name for name in REQUIRED if not fields[name]]
    return {
        "status": "review_form_shown",
        "property": {"id": found[0]["id"], "title": found[0]["title"]},
        "missing_required": missing,
        "needs_checking": dropped,
        "message": (
            "The visitor now sees a review form for this listing. Nothing has "
            "been submitted or saved, and no viewing is booked. They must check "
            "the details, tick the consent box and press Submit themselves. "
            "Ask them to do that; never say it is sent, saved or booked."
        ),
    }


def execute(raw_arguments: str | None) -> dict:
    try:
        parsed = json.loads(raw_arguments or "{}")
    except (TypeError, json.JSONDecodeError):
        return {"error": "The tool arguments were not valid JSON."}
    if not isinstance(parsed, dict):
        return {"error": "The tool arguments must be a JSON object."}
    try:
        arguments = ViewingArguments.model_validate(parsed)
    except ValidationError as error:
        details = [
            (".".join(str(p) for p in e["loc"]) + ": " if e["loc"] else "") + e["msg"]
            for e in error.errors(include_url=False)
        ]
        return {"error": "Invalid viewing request arguments.", "details": details}
    return run_prepare_viewing_request(arguments)


def draft_for_turn(turn: list, card_for) -> Optional[dict]:
    """The review form to show under this turn's reply: from the last
    successful prepare_viewing_request call in the turn, re-validated, with
    the property re-read from the catalogue. None if there was no such call."""
    results = {
        m.get("tool_call_id"): m.get("content")
        for m in turn if m.get("role") == "tool"
    }
    for message in reversed(turn):
        for call in reversed(message.get("tool_calls") or []):
            if call.get("function", {}).get("name") != "prepare_viewing_request":
                continue
            try:
                outcome = json.loads(results.get(call.get("id")) or "")
            except (TypeError, json.JSONDecodeError):
                continue
            if not isinstance(outcome, dict) or outcome.get("status") != "review_form_shown":
                continue
            try:
                arguments = ViewingArguments.model_validate(json.loads(call["function"]["arguments"] or "{}"))
            except (ValidationError, TypeError, json.JSONDecodeError):
                continue
            found, _ = available_records([arguments.property_id])
            if not found:
                return None
            fields, _ = _prefill(arguments)
            return {"property": card_for(found[0]), "fields": fields}
    return None
