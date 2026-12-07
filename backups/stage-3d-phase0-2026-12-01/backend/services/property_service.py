
import json
from pathlib import Path
from typing import Optional

# Locate the property catalogue in backend/data/ (this file lives in backend/services/)
BASE_DIR = Path(__file__).resolve().parent.parent
PROPERTIES_FILE = BASE_DIR / "data" / "properties.json"

def load_properties() -> list:
    """Load property records from the JSON catalogue."""

    if not PROPERTIES_FILE.exists():
        raise FileNotFoundError(
            f"Property catalogue not found: {PROPERTIES_FILE}"
        )

    with open(PROPERTIES_FILE, "r", encoding="utf-8") as file:
        properties = json.load(file)

    if not isinstance(properties, list):
        raise ValueError("Property catalogue must contain a JSON list.")

    return properties

def search_properties(
    city: Optional[str] = None,
    property_type: Optional[str] = None,
    transaction_type: Optional[str] = None,
    min_price: Optional[float] = None,
    max_price: Optional[float] = None,
    currency: Optional[str] = None,
    bedrooms: Optional[int] = None,
    features: Optional[list] = None,
    status: str = "available"
) -> list:
    """
    Search properties using optional filters.

    Returns only properties matching all supplied filters.
    """

    properties = load_properties()
    matching_properties = []

    for property_data in properties:

        # Only return properties with the requested status
        if _text(property_data, "status").lower() != status.lower():
            continue

        # Filter by city. Some listings name their place only in `location`
        # (for example "Son Vida, Mallorca"), so the city, location and
        # country are all searched.
        if city:
            place = " ".join(
                _text(property_data, key) for key in ("city", "location", "country")
            ).lower()
            if city.lower() not in place:
                continue

        # Filter by property type. A listing whose type is not recorded
        # never matches a type filter.
        if property_type:
            if _text(property_data, "property_type").lower() != property_type.lower():
                continue

        # Filter by sale or rent. A listing whose transaction type is not
        # recorded never matches this filter.
        if transaction_type:
            if _text(property_data, "transaction_type").lower() != transaction_type.lower():
                continue

        # Filter by currency
        if currency:
            if _text(property_data, "currency").upper() != currency.upper():
                continue

        price = property_data.get("price")

        # Filter by minimum price
        if min_price is not None:
            if price is None or price < min_price:
                continue

        # Filter by maximum price
        if max_price is not None:
            if price is None or price > max_price:
                continue

        # Filter by minimum number of bedrooms
        if bedrooms is not None:
            if (property_data.get("bedrooms") or 0) < bedrooms:
                continue

        # Require every requested feature to be present. A requested feature
        # matches when it appears within a listed one, ignoring case, so
        # "pool" matches "Private swimming pool".
        if features:
            available_features = [
                feature.lower()
                for feature in (property_data.get("features") or [])
            ]

            if not all(
                any(
                    feature.lower().strip() in available
                    for available in available_features
                )
                for feature in features
            ):
                continue

        matching_properties.append(property_data)

    return matching_properties

def _text(property_data: dict, key: str) -> str:
    """A text field as a string; missing or null values become ""."""
    value = property_data.get(key)
    return value if isinstance(value, str) else ""


def get_property_by_id(property_id: str) -> Optional[dict]:
    """Retrieve one property using its unique ID."""

    properties = load_properties()

    for property_data in properties:
        if property_data.get("id") == property_id:
            return property_data

    return None