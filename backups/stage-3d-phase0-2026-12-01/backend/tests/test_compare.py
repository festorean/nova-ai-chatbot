"""Stage 3B: get_property_details, compare_properties, deterministic
comparisons, reference context and the comparison sent to the browser.
Groq is faked; nothing touches the network or Google Sheets."""

import json
from unittest import mock

from tests.fakes import text, tool_calls
from tests.base import BackendTestCase

import main
from services import property_cards
from services.property_comparison import compare_area, compare_price, compare_records
from services.property_service import get_property_by_id
from services.property_tools import TOOLS, execute_tool_call


def run(name, **arguments):
    return execute_tool_call(name, json.dumps(arguments))


def record(id, **values):
    """An in-memory record for comparison-rule tests (never written anywhere)."""
    base = {"id": id, "price": 100, "currency": "EUR", "price_period": None,
            "bedrooms": 2, "bathrooms": 1, "area": 50, "area_unit": "sqm"}
    return {**base, **values}


class DetailsToolTests(BackendTestCase):
    def test_tools_are_offered_to_the_model(self):
        names = [tool["function"]["name"] for tool in TOOLS]
        self.assertEqual(names, ["search_properties", "get_property_details", "compare_properties",
                                 "prepare_viewing_request"])
        for tool in TOOLS[1:3]:
            params = tool["function"]["parameters"]
            self.assertEqual(params["required"], ["property_ids"])
            self.assertFalse(params["additionalProperties"])

    def test_one_property(self):
        result = run("get_property_details", property_ids=["NOVA-001"])
        [listing] = result["properties"]
        record = get_property_by_id("NOVA-001")
        for key, value in listing.items():
            self.assertEqual(value, record[key], key)  # original catalogue values
        self.assertEqual(listing["description"], record["description"])
        self.assertNotIn("image", listing)
        self.assertNotIn("status", listing)
        self.assertNotIn("not_found", result)

    def test_multiple_properties_in_the_order_asked(self):
        result = run("get_property_details", property_ids=["NOVA-006", "NOVA-002"])
        self.assertEqual([p["id"] for p in result["properties"]], ["NOVA-006", "NOVA-002"])

    def test_unknown_ids_are_reported_not_invented(self):
        result = run("get_property_details", property_ids=["NOVA-001", "NOVA-999"])
        self.assertEqual([p["id"] for p in result["properties"]], ["NOVA-001"])
        self.assertEqual(result["not_found"], ["NOVA-999"])
        self.assertIn("not in the catalogue", result["message"])

    def test_only_unknown_ids(self):
        result = run("get_property_details", property_ids=["NOVA-998"])
        self.assertEqual(result["properties"], [])
        self.assertEqual(result["not_found"], ["NOVA-998"])

    def test_duplicates_removed_and_case_normalised(self):
        result = run("get_property_details", property_ids=["nova-001", "NOVA-001", " NOVA-001 "])
        self.assertEqual([p["id"] for p in result["properties"]], ["NOVA-001"])

    def test_malformed_ids_are_rejected(self):
        for ids in (["Meridian Villa"], ["NOVA-001; drop"], [1], [], "NOVA-001", ["../etc"]):
            with self.subTest(ids=ids):
                result = run("get_property_details", property_ids=ids)
                self.assertEqual(result["error"], "Invalid details arguments.")

    def test_missing_or_extra_arguments(self):
        self.assertIn("error", run("get_property_details"))
        self.assertIn("error", run("get_property_details", property_ids=["NOVA-001"], city="Dubai"))

    def test_withdrawn_listing_is_not_returned(self):
        withdrawn = {**get_property_by_id("NOVA-001"), "status": "sold"}
        with mock.patch("services.property_comparison.get_property_by_id", return_value=withdrawn):
            result = run("get_property_details", property_ids=["NOVA-001"])
        self.assertEqual(result["properties"], [])
        self.assertEqual(result["not_found"], ["NOVA-001"])


class CompareToolTests(BackendTestCase):
    def test_two_dubai_villas(self):
        result = run("compare_properties", property_ids=["NOVA-001", "NOVA-003"])
        self.assertEqual([p["id"] for p in result["properties"]], ["NOVA-001", "NOVA-003"])
        c = result["comparison"]
        self.assertEqual(c["price"]["lowest"], ["NOVA-001"])     # AED 4.8m < 6.5m
        self.assertEqual(c["price"]["highest"], ["NOVA-003"])
        self.assertEqual(c["price"]["difference"], 1_700_000)
        self.assertEqual(c["price"]["currency"], "AED")
        self.assertEqual(c["bedrooms"]["highest"], ["NOVA-003"])  # 5 > 4
        self.assertEqual(c["bathrooms"]["highest"], ["NOVA-003"])  # 6 > 5
        self.assertEqual(c["area"]["highest"], ["NOVA-003"])       # 560 > 420
        self.assertEqual(c["area"]["unit"], "sqm")
        # Compact: no descriptions or images for the model.
        self.assertNotIn("description", result["properties"][0])
        self.assertNotIn("image", result["properties"][0])
        self.assertIn("features", result["properties"][0])

    def test_more_than_two(self):
        result = run("compare_properties", property_ids=["NOVA-001", "NOVA-002", "NOVA-003"])
        c = result["comparison"]
        self.assertEqual(c["price"]["lowest"], ["NOVA-002"])
        self.assertEqual(c["bedrooms"]["lowest"], ["NOVA-002"])
        self.assertEqual(c["area"]["highest"], ["NOVA-003"])

    def test_different_currencies_have_no_winner(self):
        # The Sol House (EUR 4,850,000) against The Belgravia Residence (GBP 7,250,000).
        price = run("compare_properties", property_ids=["NOVA-005", "NOVA-006"])["comparison"]["price"]
        self.assertFalse(price["comparable"])
        self.assertEqual(price["reason"], "different_currencies")
        self.assertEqual(price["currencies"], ["EUR", "GBP"])
        self.assertNotIn("lowest", price)
        self.assertNotIn("difference", price)

    def test_sale_against_rent_has_no_price_winner(self):
        price = run("compare_properties", property_ids=["NOVA-002", "NOVA-004"])["comparison"]["price"]
        self.assertFalse(price["comparable"])
        self.assertEqual(price["reason"], "different_price_periods")

    def test_same_currency_on_the_site_homes(self):
        price = run("compare_properties", property_ids=["NOVA-005", "NOVA-007"])["comparison"]["price"]
        self.assertEqual(price["lowest"], ["NOVA-007"])  # EUR 3.95m < 4.85m
        self.assertEqual(price["difference"], 900_000)

    def test_ties_name_every_listing(self):
        # The Sol House and The Meridian Villa both record 4 bedrooms and 420 sqm.
        c = run("compare_properties", property_ids=["NOVA-005", "NOVA-001"])["comparison"]
        self.assertTrue(c["bedrooms"]["all_equal"])
        self.assertEqual(c["bedrooms"]["highest"], ["NOVA-005", "NOVA-001"])
        self.assertTrue(c["area"]["all_equal"])

    def test_needs_two_distinct_known_ids(self):
        self.assertIn("at least two", run("compare_properties", property_ids=["NOVA-001", "nova-001"])["error"])
        result = run("compare_properties", property_ids=["NOVA-001", "NOVA-999"])
        self.assertIn("Fewer than two", result["error"])
        self.assertEqual(result["not_found"], ["NOVA-999"])
        self.assertIn("at most", run("compare_properties", property_ids=[f"NOVA-00{i}" for i in range(1, 6)])["error"])

    def test_unknown_id_among_known_ones(self):
        result = run("compare_properties", property_ids=["NOVA-001", "NOVA-002", "NOVA-999"])
        self.assertEqual(len(result["properties"]), 2)
        self.assertEqual(result["not_found"], ["NOVA-999"])

    def test_catalogue_values_unchanged(self):
        before = json.dumps(get_property_by_id("NOVA-006"), sort_keys=True)
        run("compare_properties", property_ids=["NOVA-005", "NOVA-006"])
        self.assertEqual(json.dumps(get_property_by_id("NOVA-006"), sort_keys=True), before)


class ComparisonRuleTests(BackendTestCase):
    """The deterministic rules, on in-memory records."""

    def test_same_unit_area(self):
        area = compare_area([record("A", area=80), record("B", area=120)])
        self.assertEqual((area["highest"], area["lowest"], area["unit"]), (["B"], ["A"], "sqm"))

    def test_different_unit_area_has_no_winner(self):
        area = compare_area([record("A", area=80), record("B", area=900, area_unit="sqft")])
        self.assertEqual(area, {"comparable": False, "reason": "different_units", "units": ["sqft", "sqm"]})

    def test_missing_values_are_never_zero(self):
        c = compare_records([record("A", bedrooms=None, area=None), record("B", bedrooms=3), record("C", bedrooms=1)])
        self.assertEqual(c["bedrooms"]["highest"], ["B"])
        self.assertEqual(c["bedrooms"]["lowest"], ["C"])  # not A
        self.assertEqual(c["bedrooms"]["missing"], ["A"])
        self.assertEqual(c["area"]["missing"], ["A"])

    def test_too_few_values_to_compare(self):
        c = compare_records([record("A", bathrooms=None), record("B")])
        self.assertEqual(c["bathrooms"]["reason"], "missing_values")
        self.assertEqual(c["bathrooms"]["missing"], ["A"])
        price = compare_price([record("A", price=None), record("B")])
        self.assertFalse(price["comparable"])
        self.assertEqual(price["missing"], ["A"])

    def test_deterministic(self):
        records = [record("A", price=300), record("B", price=100), record("C", price=100)]
        results = {json.dumps(compare_records(records), sort_keys=True) for _ in range(20)}
        self.assertEqual(len(results), 1)
        self.assertEqual(compare_records(records)["price"]["lowest"], ["B", "C"])


class ReferenceContextTests(BackendTestCase):
    def system_prompt(self, call_index=-1):
        return self.groq.calls[call_index]["messages"][0]["content"]

    def test_new_conversation_says_nothing_shown(self):
        self.groq.script = [text("Hello.")]
        self.chat("Compare the two")
        self.assertIn("No listings have been shown", self.system_prompt())

    def test_follow_up_sees_the_listings_shown(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            text("The Meridian Villa and The Palm Courtyard."),
            tool_calls(("c2", "compare_properties", {"property_ids": ["NOVA-001", "NOVA-003"]})),
            text("The Palm Courtyard has more bedrooms."),
        ]
        cid = self.chat("Show me Dubai villas").json()["conversation_id"]
        res = self.chat("Which has more bedrooms?", cid)
        prompt = self.system_prompt(2)
        self.assertIn("- NOVA-001: The Meridian Villa\n- NOVA-003: The Palm Courtyard", prompt)
        # Searched but not named listings are not "shown".
        self.assertNotIn("NOVA-002", prompt)
        comparison = res.json()["comparison"]
        self.assertEqual(comparison["bedrooms"]["highest"], ["NOVA-003"])

    def test_most_recent_reply_first(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai"})),
            text("The Meridian Villa."),
            text("The Solstice Residence is also there."),
            text("Ok."),
        ]
        cid = self.chat("Dubai?").json()["conversation_id"]
        self.chat("Others?", cid)
        self.chat("Thanks", cid)
        self.assertIn("- NOVA-002: The Solstice Residence\n- NOVA-001: The Meridian Villa", self.system_prompt())

    def test_the_one_with_the_pool_gets_exact_details(self):
        # Two shown listings have a private pool; Nova must ask, not choose.
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            text("The Meridian Villa and The Palm Courtyard."),
            text("Both have a private swimming pool. Which one do you mean?"),
            tool_calls(("c2", "get_property_details", {"property_ids": ["NOVA-003"]})),
            text("The Palm Courtyard has a large landscaped garden."),
        ]
        cid = self.chat("Dubai villas").json()["conversation_id"]
        ambiguous = self.chat("Tell me more about the one with the pool", cid).json()
        self.assertEqual(ambiguous["properties"], [])
        self.assertIsNone(ambiguous["comparison"])
        detail = self.chat("The Palm Courtyard", cid).json()
        self.assertEqual([c["id"] for c in detail["properties"]], ["NOVA-003"])
        [listing] = json.loads(self.groq.calls[4]["messages"][-1]["content"])["properties"]
        self.assertEqual(listing["features"], get_property_by_id("NOVA-003")["features"])

    def test_expired_conversation_forgets_the_listings(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            text("The Meridian Villa and The Palm Courtyard."),
            text("Which listings would you like me to compare? I can search again."),
        ]
        cid = self.chat("Dubai villas").json()["conversation_id"]
        self.clock.now += main.CONVERSATION_TTL_SECONDS + 1
        res = self.chat("Compare the two", cid)
        self.assertNotEqual(res.json()["conversation_id"], cid)
        self.assertIn("No listings have been shown", self.system_prompt())
        self.assertIsNone(res.json()["comparison"])

    def test_trimmed_turns_drop_out_of_context(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            text("The Meridian Villa."),
            *[text("Ok.") for _ in range(main.MAX_HISTORY_TURNS + 1)],
        ]
        cid = self.chat("Dubai villas").json()["conversation_id"]
        for _ in range(main.MAX_HISTORY_TURNS):
            self.chat("Hm", cid)
        self.chat("Compare it", cid)
        self.assertIn("No listings have been shown", self.system_prompt())


class ComparisonResponseTests(BackendTestCase):
    def compare_chat(self, ids, reply="Here is the comparison."):
        self.groq.script = [
            tool_calls(("c1", "compare_properties", {"property_ids": ids})),
            text(reply),
        ]
        return self.chat("Compare them").json()

    def test_comparison_built_from_the_catalogue(self):
        data = self.compare_chat(["NOVA-001", "NOVA-003"], "The Palm Courtyard is AED 1.")
        comparison = data["comparison"]
        [villa, palm] = comparison["properties"]
        record = get_property_by_id("NOVA-003")
        self.assertEqual(palm["price"], record["price"])  # not the model's "AED 1"
        self.assertEqual(palm["features"], record["features"])
        self.assertEqual(palm["property_type"], "villa")
        self.assertEqual(palm["image"], record["image"])
        self.assertEqual(comparison["price"]["lowest"], ["NOVA-001"])
        # The compared listing is in the table, so no separate card.
        self.assertEqual(data["properties"], [])

    def test_different_currencies_reach_the_browser(self):
        comparison = self.compare_chat(["NOVA-005", "NOVA-006"])["comparison"]
        self.assertEqual(comparison["price"]["reason"], "different_currencies")
        belgravia = comparison["properties"][1]
        self.assertIsNone(belgravia["transaction_type"])
        self.assertIsNone(belgravia["property_type"])
        self.assertEqual(belgravia["features"], [])

    def test_failed_comparison_shows_nothing(self):
        data = self.compare_chat(["NOVA-001", "NOVA-999"])
        self.assertIsNone(data["comparison"])

    def test_card_for_a_listing_outside_the_comparison_is_kept(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai"})),
            tool_calls(("c2", "compare_properties", {"property_ids": ["NOVA-001", "NOVA-003"]})),
            text("The Palm Courtyard is larger. The Solstice Residence is an apartment."),
        ]
        data = self.chat("Compare the villas").json()
        self.assertEqual([c["id"] for c in data["properties"]], ["NOVA-002"])
        self.assertEqual([p["id"] for p in data["comparison"]["properties"]], ["NOVA-001", "NOVA-003"])

    def test_comparison_failure_keeps_the_reply(self):
        with mock.patch.object(main, "comparison_for_turn", side_effect=OSError("disk")):
            res = self.chat_after_compare()
        self.assertEqual(res.status_code, 200)
        self.assertIsNone(res.json()["comparison"])

    def chat_after_compare(self):
        self.groq.script = [
            tool_calls(("c1", "compare_properties", {"property_ids": ["NOVA-001", "NOVA-003"]})),
            text("Compared."),
        ]
        return self.chat("Compare")

    def test_compared_listings_become_card_eligible_later(self):
        # A listing reached through compare (not search) can still get a card.
        self.groq.script = [
            tool_calls(("c1", "compare_properties", {"property_ids": ["NOVA-001", "NOVA-003"]})),
            text("Compared."),
            text("The Meridian Villa is the smaller one."),
        ]
        cid = self.chat("Compare").json()["conversation_id"]
        later = self.chat("Which is smaller?", cid).json()
        self.assertEqual([c["id"] for c in later["properties"]], ["NOVA-001"])
        self.assertIsNone(later["comparison"])

    def test_searched_ids_reader_handles_compare_results(self):
        messages = [{"role": "tool", "content": json.dumps(run("compare_properties", property_ids=["NOVA-001", "NOVA-002"]))}]
        self.assertEqual(property_cards.searched_property_ids(messages), ["NOVA-001", "NOVA-002"])
