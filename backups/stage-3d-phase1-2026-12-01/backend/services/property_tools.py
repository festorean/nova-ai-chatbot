"""
Groq tool definitions for the property catalogue, and safe execution of the
tool calls the model asks for.

The model's arguments arrive as a JSON string that may be invalid or contain
parameters that were never defined, so every call is parsed and validated here
before `search_properties` runs. Problems are returned to the model as a tool
result ({"error": ...}) rather than raised, so it can correct itself or explain.
"""

import json
import re
from typing import Literal, Optional

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)

from services.property_comparison import (
    MAX_COMPARE,
    MIN_COMPARE,
    available_records,
    compare_records,
)
from services.property_service import load_properties, search_properties
from services.viewing import (
    PREPARE_VIEWING_REQUEST_TOOL,
    ViewingArguments,
    run_prepare_viewing_request,
)

MAX_RESULTS = 10

# Fields of a listing the model may see. Internal fields such as `status` are
# left out (only available listings are ever returned), and so is `image`: the
# model never needs it, and it would spend tokens against Groq's rate limit.
# A null value means the catalogue does not record that fact.
PUBLIC_FIELDS = (
    "id", "slug", "title", "transaction_type", "property_type", "country",
    "city", "location", "price", "currency", "price_period", "bedrooms",
    "bathrooms", "area", "area_unit", "features", "description",
    "availability", "demo_listing",
)

SEARCH_PROPERTIES_TOOL = {
    "type": "function",
    "function": {
        "name": "search_properties",
        "description": (
            "Search Nova Properties' catalogue of available demonstration "
            "listings. Call it before naming, describing, recommending or "
            "comparing any property. Every filter is optional: pass only what "
            "the customer has actually said, and leave the rest out."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "city": {
                    "type": "string",
                    "description": "City name, for example 'Dubai'.",
                },
                "property_type": {
                    "type": "string",
                    "description": "Type of home, for example 'villa' or 'apartment'.",
                },
                "transaction_type": {
                    "type": "string",
                    "enum": ["sale", "rent"],
                    "description": "'sale' to buy, 'rent' to rent.",
                },
                "min_price": {
                    "type": "number",
                    "minimum": 0,
                    "description": "Minimum price. Only together with currency.",
                },
                "max_price": {
                    "type": "number",
                    "minimum": 0,
                    "description": (
                        "Maximum price. Only together with currency. For "
                        "rentals, the price per period shown in the results."
                    ),
                },
                "currency": {
                    "type": "string",
                    "description": (
                        "Three-letter currency code the customer stated, for "
                        "example 'AED'. Required with min_price or max_price. "
                        "Never guess it."
                    ),
                },
                "bedrooms": {
                    "type": "integer",
                    "minimum": 0,
                    "description": "Minimum number of bedrooms.",
                },
                "features": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": (
                        "Features that must all be present, in short words, "
                        "for example ['pool', 'garden']."
                    ),
                },
            },
            "additionalProperties": False,
        },
    },
}

# Listings are referred to by their catalogue id, for example "NOVA-001".
PROPERTY_ID_PATTERN = r"^[A-Z]{2,10}-[0-9]{1,6}$"
MAX_DETAILS = 6

# What compare_properties shows the model for each listing: enough to explain
# the differences, without descriptions or images (Groq's rate limit).
COMPARE_FIELDS = (
    "id", "title", "location", "transaction_type", "property_type", "price",
    "currency", "price_period", "bedrooms", "bathrooms", "area", "area_unit",
    "features", "availability",
)

_IDS_DESCRIPTION = (
    "Catalogue ids, for example ['NOVA-001']. Use only ids from earlier tool "
    "results or the conversation context; never make one up."
)

GET_PROPERTY_DETAILS_TOOL = {
    "type": "function",
    "function": {
        "name": "get_property_details",
        "description": (
            "Get the exact catalogue record of listings already identified in "
            "this conversation, by id. Use it when the visitor asks for more "
            "about a specific listing. Unknown ids are reported, not guessed."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "property_ids": {
                    "type": "array",
                    "items": {"type": "string"},
                    "minItems": 1,
                    "maxItems": MAX_DETAILS,
                    "description": _IDS_DESCRIPTION,
                },
            },
            "required": ["property_ids"],
            "additionalProperties": False,
        },
    },
}

COMPARE_PROPERTIES_TOOL = {
    "type": "function",
    "function": {
        "name": "compare_properties",
        "description": (
            "Compare two to four listings by id. Returns their records and a "
            "computed comparison (lowest and highest price, most bedrooms and "
            "bathrooms, largest area), or the reason a value can't be compared. "
            "Use it for any comparison or 'which is bigger/cheaper/has more' "
            "question; state only the winners it returns."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "property_ids": {
                    "type": "array",
                    "items": {"type": "string"},
                    "minItems": MIN_COMPARE,
                    "maxItems": MAX_COMPARE,
                    "description": _IDS_DESCRIPTION,
                },
            },
            "required": ["property_ids"],
            "additionalProperties": False,
        },
    },
}

TOOLS = [
    SEARCH_PROPERTIES_TOOL,
    GET_PROPERTY_DETAILS_TOOL,
    COMPARE_PROPERTIES_TOOL,
    PREPARE_VIEWING_REQUEST_TOOL,
]
TOOL_NAMES = tuple(tool["function"]["name"] for tool in TOOLS)


class SearchArguments(BaseModel):
    """Validated arguments for search_properties."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    city: Optional[str] = Field(default=None, max_length=80)
    property_type: Optional[str] = Field(default=None, max_length=40)
    transaction_type: Optional[Literal["sale", "rent"]] = None
    min_price: Optional[float] = Field(default=None, ge=0)
    max_price: Optional[float] = Field(default=None, ge=0)
    currency: Optional[str] = Field(default=None, pattern=r"^[A-Z]{3}$")
    bedrooms: Optional[int] = Field(default=None, ge=0, le=50)
    features: Optional[list[str]] = Field(default=None, max_length=10)

    @field_validator("city", "property_type", "currency", "transaction_type", mode="before")
    @classmethod
    def blank_is_missing(cls, value):
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("currency", mode="before")
    @classmethod
    def upper_currency(cls, value):
        return value.strip().upper() if isinstance(value, str) else value

    @field_validator("transaction_type", mode="before")
    @classmethod
    def lower_transaction_type(cls, value):
        return value.strip().lower() if isinstance(value, str) else value

    @field_validator("features")
    @classmethod
    def clean_features(cls, value):
        if value is None:
            return None
        cleaned = [f.strip() for f in value if isinstance(f, str) and f.strip()]
        if any(len(f) > 60 for f in cleaned):
            raise ValueError("each feature must be at most 60 characters")
        return cleaned or None

    @model_validator(mode="after")
    def check_prices(self):
        has_price = self.min_price is not None or self.max_price is not None
        if has_price and not self.currency:
            raise ValueError(
                "currency is required when filtering by price; ask the "
                "customer which currency they mean instead of guessing"
            )
        if (
            self.min_price is not None
            and self.max_price is not None
            and self.min_price > self.max_price
        ):
            raise ValueError("min_price cannot be greater than max_price")
        return self


class PropertyIdsArguments(BaseModel):
    """Validated ids for get_property_details and compare_properties.
    Ids are upper-cased and duplicates removed, keeping the first."""

    model_config = ConfigDict(extra="forbid")

    property_ids: list[str] = Field(min_length=1, max_length=20)

    @field_validator("property_ids", mode="before")
    @classmethod
    def clean_ids(cls, value):
        if not isinstance(value, list):
            return value
        cleaned = []
        for item in value:
            if not isinstance(item, str):
                raise ValueError("each id must be text")
            item = item.strip().upper()
            if not re.fullmatch(PROPERTY_ID_PATTERN, item):
                raise ValueError(f"'{item[:20]}' is not a catalogue id such as NOVA-001")
            if item not in cleaned:
                cleaned.append(item)
        return cleaned


def _public(listing: dict) -> dict:
    return {key: listing[key] for key in PUBLIC_FIELDS if key in listing}


def run_search_properties(arguments: SearchArguments) -> dict:
    filters = arguments.model_dump(exclude_none=True)
    matches = search_properties(**filters)

    result = {
        "filters_used": filters,
        "count": len(matches),
        "properties": [_public(p) for p in matches[:MAX_RESULTS]],
        "note": "All listings are fictional demonstration listings.",
    }
    if len(matches) > MAX_RESULTS:
        result["truncated"] = True
    if not matches:
        result["message"] = "No available properties match these filters."
        # What the catalogue does hold, so alternatives suggested to the
        # customer come from facts rather than guesses.
        result["catalogue_overview"] = _catalogue_overview()
    return result


def _catalogue_overview() -> dict:
    available = [
        p for p in load_properties()
        if str(p.get("status", "")).lower() == "available"
    ]

    def values(key):
        return sorted({str(p[key]) for p in available if p.get(key) is not None})

    return {
        "available_listings": len(available),
        "cities": values("city"),
        "locations": values("location"),
        "property_types": values("property_type"),
        "transaction_types": values("transaction_type"),
        "currencies": values("currency"),
    }


def run_get_property_details(arguments: PropertyIdsArguments) -> dict:
    ids = arguments.property_ids
    if len(ids) > MAX_DETAILS:
        return {"error": f"Ask for at most {MAX_DETAILS} listings at a time."}
    found, not_found = available_records(ids)
    result = {
        "properties": [_public(p) for p in found],
        "note": "All listings are fictional demonstration listings.",
    }
    if not_found:
        result["not_found"] = not_found
        result["message"] = (
            "These ids are not in the catalogue. Say so, and do not describe "
            "them; ask the visitor which listing they mean or search again."
        )
    return result


def run_compare_properties(arguments: PropertyIdsArguments) -> dict:
    ids = arguments.property_ids
    if len(ids) < MIN_COMPARE:
        return {"error": "Comparing needs at least two different listing ids."}
    if len(ids) > MAX_COMPARE:
        return {"error": f"Compare at most {MAX_COMPARE} listings at a time."}
    found, not_found = available_records(ids)
    if len(found) < MIN_COMPARE:
        return {
            "error": "Fewer than two of these ids are in the catalogue, so there is nothing to compare.",
            "not_found": not_found,
        }
    result = {
        "properties": [
            {key: p.get(key) for key in COMPARE_FIELDS if key in p} for p in found
        ],
        "comparison": compare_records(found),
        "note": (
            "Fictional demonstration listings. Winners are computed; state only "
            "these. comparable: false means no winner: never convert currencies "
            "or estimate. null means the catalogue does not specify it."
        ),
    }
    if not_found:
        result["not_found"] = not_found
    return result


def _invalid(error: ValidationError, what: str) -> dict:
    details = [
        (".".join(str(p) for p in e["loc"]) + ": " if e["loc"] else "") + e["msg"]
        for e in error.errors(include_url=False)
    ]
    return {"error": f"Invalid {what} arguments.", "details": details}


_RUNNERS = {
    "search_properties": (SearchArguments, run_search_properties, "search"),
    "get_property_details": (PropertyIdsArguments, run_get_property_details, "details"),
    "compare_properties": (PropertyIdsArguments, run_compare_properties, "comparison"),
    "prepare_viewing_request": (ViewingArguments, run_prepare_viewing_request, "viewing request"),
}


def execute_tool_call(name: str, raw_arguments: str | None) -> dict:
    """Run one tool call from the model. Always returns a JSON-safe dict."""

    if name not in _RUNNERS:
        return {"error": f"Unknown tool '{name}'. The tools are: {', '.join(TOOL_NAMES)}."}
    model, runner, what = _RUNNERS[name]

    try:
        parsed = json.loads(raw_arguments or "{}")
    except (TypeError, json.JSONDecodeError):
        return {"error": "The tool arguments were not valid JSON."}

    if not isinstance(parsed, dict):
        return {"error": "The tool arguments must be a JSON object."}

    try:
        arguments = model.model_validate(parsed)
    except ValidationError as error:
        return _invalid(error, what)

    try:
        return runner(arguments)
    except Exception as error:  # catalogue missing or unreadable
        print("Property tool error:", name, type(error).__name__, str(error))
        return {"error": "The property catalogue is unavailable right now."}
