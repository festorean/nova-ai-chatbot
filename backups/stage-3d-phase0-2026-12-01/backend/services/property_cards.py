"""
Property cards for the chat: structured data the frontend shows under Nova's
reply, for the listings that reply names.

Cards are built from the canonical catalogue, never from the model's text, so a
card only ever shows recorded facts. A listing gets a card only when both are
true:
  1. a search_properties result in this conversation returned it, and
  2. the final reply names it (by title, or by id).
A name the model made up matches no searched listing, so it gets no card; a
real listing named without ever being searched gets none either.
"""

import json
import re

from services.property_comparison import MIN_COMPARE, available_records, compare_records
from services.property_service import get_property_by_id

MAX_CARDS = 6

# What a card shows. Everything comes straight from the catalogue record;
# null means the catalogue does not record that fact.
CARD_FIELDS = (
    "id", "slug", "title", "location", "transaction_type", "price",
    "currency", "price_period", "bedrooms", "bathrooms", "area", "area_unit",
    "availability", "demo_listing",
)


def searched_property_ids(messages: list) -> list[str]:
    """Ids of every listing a search_properties result returned, in order,
    from the tool messages of the conversation (earlier turns included)."""
    ids: list[str] = []
    for message in messages:
        if message.get("role") != "tool":
            continue
        try:
            result = json.loads(message.get("content") or "")
        except (TypeError, json.JSONDecodeError):
            continue
        if not isinstance(result, dict):
            continue
        for listing in result.get("properties") or []:
            listing_id = listing.get("id") if isinstance(listing, dict) else None
            if isinstance(listing_id, str) and listing_id not in ids:
                ids.append(listing_id)
    return ids


def _first_mention(reply: str, listing: dict) -> int | None:
    """Where the reply first names this listing, or None. Matches the title
    with or without a leading "The", case-insensitively and as whole words,
    or the listing id."""
    title = str(listing.get("title") or "").strip()
    short = re.sub(r"^the\s+", "", title, flags=re.IGNORECASE)
    positions = []
    for name in {title, short, str(listing.get("id") or "")}:
        if len(name) < 3:
            continue
        match = re.search(rf"(?<!\w){re.escape(name)}(?!\w)", reply, re.IGNORECASE)
        if match:
            positions.append(match.start())
    return min(positions) if positions else None


def card_for_record(listing: dict) -> dict:
    """Public name for building one card from a catalogue record."""
    return _card(listing)


def _card(listing: dict) -> dict:
    card = {key: listing.get(key) for key in CARD_FIELDS}
    image = listing.get("image")
    if isinstance(image, dict) and image.get("src"):
        card["image"] = {key: image.get(key) for key in ("src", "alt", "width", "height")}
    else:
        card["image"] = None
    return card


def cards_for_reply(reply: str, messages: list) -> list[dict]:
    """Cards for the searched listings the reply names, in the order the
    reply names them, at most MAX_CARDS."""
    mentioned = []
    for listing_id in searched_property_ids(messages):
        listing = get_property_by_id(listing_id)
        # Skip a listing removed or withdrawn since it was searched.
        if not listing or str(listing.get("status", "")).lower() != "available":
            continue
        position = _first_mention(reply, listing)
        if position is not None:
            mentioned.append((position, listing))
    mentioned.sort(key=lambda item: item[0])
    return [_card(listing) for _, listing in mentioned[:MAX_CARDS]]


# --- Comparisons and conversation context (Stage 3B) ---

MAX_CONTEXT_LISTINGS = 10


def _tool_names(messages: list) -> dict:
    """tool_call_id -> tool name, from the assistant's tool-call messages."""
    names = {}
    for message in messages:
        for call in message.get("tool_calls") or []:
            try:
                names[call["id"]] = call["function"]["name"]
            except (KeyError, TypeError):
                continue
    return names


def compared_property_ids(messages: list) -> list[str]:
    """Ids from the last successful compare_properties result in these
    messages, or [] when there was none."""
    names = _tool_names(messages)
    for message in reversed(messages):
        if message.get("role") != "tool" or names.get(message.get("tool_call_id")) != "compare_properties":
            continue
        try:
            result = json.loads(message.get("content") or "")
        except (TypeError, json.JSONDecodeError):
            continue
        if isinstance(result, dict) and "error" not in result and "comparison" in result:
            return [p["id"] for p in result.get("properties", []) if isinstance(p, dict) and "id" in p]
    return []


def comparison_for_turn(turn: list) -> dict | None:
    """The comparison to show under this turn's reply: the listings it
    compared, re-read from the catalogue, with the computed comparison."""
    ids = compared_property_ids(turn)
    if not ids:
        return None
    records, _ = available_records(ids)
    if len(records) < MIN_COMPARE:
        return None
    view = {
        "properties": [
            {**_card(r), "property_type": r.get("property_type"), "features": list(r.get("features") or [])}
            for r in records
        ],
    }
    view.update(compare_records(records))
    return view


def listings_in_context(messages: list) -> list[dict]:
    """Listings the visitor has been shown (as cards or in a comparison) in
    the history still kept, most recent first. When a turn is trimmed from
    memory, its listings drop out of context with it."""
    shown: list[str] = []
    segment_start = 0
    for index, message in enumerate(messages):
        if message.get("role") == "user":
            segment_start = index
            continue
        if message.get("role") != "assistant" or message.get("tool_calls") or not message.get("content"):
            continue
        ids = [c["id"] for c in cards_for_reply(message["content"], messages[:index])]
        ids += compared_property_ids(messages[segment_start:index])
        # This reply's listings first, in the order it showed them.
        latest = list(dict.fromkeys(ids))
        shown = latest + [i for i in shown if i not in latest]
    listings = []
    for listing_id in shown[:MAX_CONTEXT_LISTINGS]:
        record = get_property_by_id(listing_id)
        if record:
            listings.append({"id": listing_id, "title": record.get("title")})
    return listings
