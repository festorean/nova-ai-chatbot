"""
The chat's enquiry step: viewing requests and requests to talk to a person.

Nova can only PREPARE an enquiry: its prepare_enquiry tool puts a form in
front of the visitor, filled with what they already said about the home they
want. It cannot save anything, notify anyone or record consent. Saving happens
only when the visitor adds their contact details to that form, ticks the
consent box and presses Submit, which posts to /leads, where everything is
validated again.

The tool takes no name, email or phone number: those go from the form straight
to /leads and never through the AI.
"""

import json
import re
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from services.property_comparison import available_records

PROPERTY_ID = re.compile(r"^[A-Z]{2,10}-[0-9]{1,6}$")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME = re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$")

# The fixed answers the forms offer, stored as written here.
TIMELINES = (
    "Within 3 months", "3 to 6 months", "6 to 12 months",
    "More than a year", "Just exploring", "Not sure yet",
)
INTENTS = ("buy", "rent", "other", "unsure")

FIELDS = (
    "intent", "preferred_location", "budget", "purchase_timeline",
    "preferred_viewing_date", "preferred_viewing_time",
)

PREPARE_ENQUIRY_TOOL = {
    "type": "function",
    "function": {
        "name": "prepare_enquiry",
        "description": (
            "Show the visitor an enquiry form: 'viewing' to view one listing, "
            "'handoff' to ask for a person. The form itself asks for their "
            "contact details. It does not submit, save or notify anyone: the "
            "visitor does that. Pass only what they stated; leave out the rest."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "kind": {"type": "string", "enum": ["viewing", "handoff"]},
                "property_id": {
                    "type": "string",
                    "description": "Catalogue id, e.g. 'NOVA-005'. Required for a viewing.",
                },
                "intent": {"type": "string", "enum": ["buy", "rent"]},
                "preferred_location": {"type": "string"},
                "budget": {"type": "string", "description": "As the visitor said it, with currency."},
                "purchase_timeline": {"type": "string", "enum": list(TIMELINES)},
                "preferred_viewing_date": {"type": "string", "description": "YYYY-MM-DD"},
                "preferred_viewing_time": {"type": "string", "description": "24-hour HH:MM"},
            },
            "required": ["kind"],
            "additionalProperties": False,
        },
    },
}


class EnquiryArguments(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    kind: Literal["viewing", "handoff"]
    property_id: Optional[str] = Field(default=None, max_length=20)
    intent: Optional[str] = Field(default=None, max_length=20)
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
        if value is None:
            return None
        value = value.upper()
        if not PROPERTY_ID.match(value):
            raise ValueError("not a catalogue id such as NOVA-001")
        return value


def _prefill(arguments: EnquiryArguments) -> tuple[dict, list[str]]:
    """The details safe to pre-fill the form with, and the names of any left
    out because they don't look right (the visitor answers in the form, and
    the server checks everything again on submit)."""
    fields = {name: getattr(arguments, name) for name in FIELDS}
    dropped = []
    checks = {
        "intent": lambda v: v in INTENTS,
        "purchase_timeline": lambda v: v in TIMELINES,
        "preferred_viewing_date": lambda v: DATE.match(v),
        "preferred_viewing_time": lambda v: TIME.match(v),
    }
    for name, ok in checks.items():
        if fields[name] and not ok(fields[name]):
            fields[name] = None
            dropped.append(name)
    if arguments.kind == "handoff":
        fields["preferred_viewing_date"] = fields["preferred_viewing_time"] = None
    return fields, dropped


def run_prepare_enquiry(arguments: EnquiryArguments) -> dict:
    listing = None
    if arguments.property_id:
        found, _ = available_records([arguments.property_id])
        if not found:
            return {
                "error": f"{arguments.property_id} is not an available listing. Ask the visitor which listing they mean.",
            }
        listing = {"id": found[0]["id"], "title": found[0]["title"]}
    elif arguments.kind == "viewing":
        return {"error": "A viewing needs property_id. Ask the visitor which listing they mean."}
    _, dropped = _prefill(arguments)
    return {
        "status": "form_shown",
        "kind": arguments.kind,
        "property": listing,
        "left_for_visitor": dropped,
        "message": (
            "The visitor now sees the form. Nothing has been submitted or "
            "saved, nobody has been notified and no viewing is booked. They "
            "must add their contact details in the form, tick the consent box "
            "and press Submit themselves. Ask them to do that."
        ),
    }


def draft_for_turn(turn: list, card_for) -> Optional[dict]:
    """The form to show under this turn's reply: from the last successful
    prepare_enquiry call in the turn, re-validated, with the property re-read
    from the catalogue. None if there was no such call."""
    results = {
        m.get("tool_call_id"): m.get("content")
        for m in turn if m.get("role") == "tool"
    }
    for message in reversed(turn):
        for call in reversed(message.get("tool_calls") or []):
            if call.get("function", {}).get("name") != "prepare_enquiry":
                continue
            try:
                outcome = json.loads(results.get(call.get("id")) or "")
            except (TypeError, json.JSONDecodeError):
                continue
            if not isinstance(outcome, dict) or outcome.get("status") != "form_shown":
                continue
            try:
                arguments = EnquiryArguments.model_validate(json.loads(call["function"]["arguments"] or "{}"))
            except (ValidationError, TypeError, json.JSONDecodeError):
                continue
            found = available_records([arguments.property_id])[0] if arguments.property_id else []
            if arguments.property_id and not found:
                return None
            fields, _ = _prefill(arguments)
            return {
                "kind": arguments.kind,
                "property": card_for(found[0]) if found else None,
                "fields": fields,
            }
    return None
