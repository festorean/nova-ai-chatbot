"""
Deterministic property comparisons.

Which listing is cheapest, largest or has the most bedrooms is worked out here
in Python from catalogue records, never by the model. Where values cannot be
compared, no winner is given and a reason code says why:

- different_currencies: prices in different currencies. Nothing is converted
  and no exchange rate is fetched or assumed.
- different_price_periods: a sale price against a rent per year (or other
  periods); not the same kind of amount.
- different_units: areas measured in different units.
- missing_values: fewer than two listings record the value.

A value the catalogue does not record (null) is listed under "missing" and is
never treated as zero.
"""

from services.property_service import get_property_by_id

MIN_COMPARE = 2
MAX_COMPARE = 4


def _ids(records, predicate):
    return [r["id"] for r in records if predicate(r)]


def _rank(records: list[dict], key: str) -> dict:
    """Highest and lowest of one numeric field among the records that
    record it. Ties list every id that shares the value."""
    known = [r for r in records if isinstance(r.get(key), (int, float))]
    missing = [r["id"] for r in records if r not in known]
    if len(known) < MIN_COMPARE:
        return {"comparable": False, "reason": "missing_values", "missing": missing}
    values = [r[key] for r in known]
    high, low = max(values), min(values)
    return {
        "comparable": True,
        "highest": _ids(known, lambda r: r[key] == high),
        "lowest": _ids(known, lambda r: r[key] == low),
        "all_equal": high == low,
        "missing": missing,
    }


def compare_price(records: list[dict]) -> dict:
    known = [r for r in records if isinstance(r.get("price"), (int, float)) and r.get("currency")]
    currencies = sorted({r["currency"] for r in known})
    if len(currencies) > 1:
        return {
            "comparable": False,
            "reason": "different_currencies",
            "currencies": currencies,
        }
    periods = {r.get("price_period") for r in known}
    if len(periods) > 1:
        return {"comparable": False, "reason": "different_price_periods"}
    result = _rank(known, "price") if known else {"comparable": False, "reason": "missing_values"}
    missing = [r["id"] for r in records if r not in known]
    result["missing"] = missing
    if result["comparable"]:
        result["currency"] = currencies[0]
        result["price_period"] = next(iter(periods))
        prices = [r["price"] for r in known]
        result["difference"] = max(prices) - min(prices)
    return result


def compare_area(records: list[dict]) -> dict:
    known = [r for r in records if isinstance(r.get("area"), (int, float)) and r.get("area_unit")]
    units = sorted({r["area_unit"] for r in known})
    if len(units) > 1:
        return {"comparable": False, "reason": "different_units", "units": units}
    result = _rank(known, "area") if known else {"comparable": False, "reason": "missing_values"}
    result["missing"] = [r["id"] for r in records if r not in known]
    if result["comparable"]:
        result["unit"] = units[0]
    return result


def compare_records(records: list[dict]) -> dict:
    """The deterministic comparison of two or more catalogue records."""
    return {
        "price": compare_price(records),
        "bedrooms": _rank(records, "bedrooms"),
        "bathrooms": _rank(records, "bathrooms"),
        "area": compare_area(records),
    }


def available_records(property_ids: list[str]) -> tuple[list[dict], list[str]]:
    """(records found and available, ids not found), in the order given."""
    found, not_found = [], []
    for property_id in property_ids:
        record = get_property_by_id(property_id)
        if record and str(record.get("status", "")).lower() == "available":
            found.append(record)
        else:
            not_found.append(property_id)
    return found, not_found
