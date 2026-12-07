"""Tool calling: search_properties as a Groq tool (Groq faked, no network)."""

import json

from tests import fakes
from tests.fakes import bad_request, text, tool_calls
from tests.base import BackendTestCase

import main
from services.property_tools import SEARCH_PROPERTIES_TOOL, execute_tool_call


def tool_results(call):
    """The tool messages a Groq call received, keyed by tool_call_id."""
    return {
        m["tool_call_id"]: json.loads(m["content"])
        for m in call["messages"]
        if m["role"] == "tool"
    }


class ToolSchemaTests(BackendTestCase):
    def test_schema_lists_the_supported_filters(self):
        fn = SEARCH_PROPERTIES_TOOL["function"]
        self.assertEqual(SEARCH_PROPERTIES_TOOL["type"], "function")
        self.assertEqual(fn["name"], "search_properties")
        self.assertEqual(
            set(fn["parameters"]["properties"]),
            {"city", "property_type", "transaction_type", "min_price",
             "max_price", "currency", "bedrooms", "features"},
        )
        self.assertFalse(fn["parameters"]["additionalProperties"])

    def test_tools_sent_on_every_call(self):
        self.chat("hello")
        call = self.groq.calls[0]
        self.assertEqual(call["tools"][0]["function"]["name"], "search_properties")
        self.assertEqual(call["tool_choice"], "auto")


class ToolLoopTests(BackendTestCase):
    def test_dubai_villas(self):
        self.groq.script = [
            tool_calls(("call_1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            text("We have two demonstration villas in Dubai: The Meridian Villa and The Palm Courtyard."),
        ]
        res = self.chat("Do you have villas in Dubai?")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        # Frontend contract: the earlier fields, plus the cards.
        self.assertEqual(set(data), {"conversation_id", "reply", "properties", "comparison", "viewing_request"})
        self.assertIsNone(data["viewing_request"])
        self.assertIsNone(data["comparison"])
        self.assertIn("Meridian Villa", data["reply"])

        second = self.groq.calls[1]["messages"]
        # The assistant's tool call goes back before its result, in Groq's format.
        assistant = second[-2]
        self.assertEqual(assistant["role"], "assistant")
        self.assertEqual(assistant["tool_calls"][0]["id"], "call_1")
        self.assertEqual(assistant["tool_calls"][0]["type"], "function")
        self.assertEqual(assistant["tool_calls"][0]["function"]["name"], "search_properties")
        self.assertEqual(second[-1]["role"], "tool")
        self.assertEqual(second[-1]["tool_call_id"], "call_1")

        result = tool_results(self.groq.calls[1])["call_1"]
        self.assertEqual(result["count"], 2)
        self.assertEqual({p["id"] for p in result["properties"]}, {"NOVA-001", "NOVA-003"})
        self.assertTrue(all(p["demo_listing"] for p in result["properties"]))
        self.assertNotIn("status", result["properties"][0])

    def test_budget_filtered_search(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {
                "city": "Dubai", "transaction_type": "sale",
                "max_price": 5000000, "currency": "aed",
            })),
            text("Two homes for sale are within 5,000,000 AED."),
        ]
        self.chat("Homes to buy in Dubai under 5 million AED?")
        result = tool_results(self.groq.calls[1])["c1"]
        self.assertEqual(result["filters_used"]["currency"], "AED")  # normalised
        self.assertEqual({p["id"] for p in result["properties"]}, {"NOVA-001", "NOVA-002"})
        self.assertTrue(all(p["price"] <= 5000000 and p["currency"] == "AED"
                            for p in result["properties"]))

    def test_price_without_currency_is_refused_not_guessed(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"max_price": 500000})),
            text("Which currency is your budget in?"),
        ]
        self.chat("Something under 500k")
        result = tool_results(self.groq.calls[1])["c1"]
        self.assertEqual(result["error"], "Invalid search arguments.")
        self.assertIn("currency is required", " ".join(result["details"]))
        self.assertNotIn("properties", result)

    def test_budget_in_another_currency_matches_nothing(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"max_price": 2000000, "currency": "USD"})),
            text("Our listings are priced in AED, so none match a USD budget."),
        ]
        self.chat("Under 2 million dollars?")
        result = tool_results(self.groq.calls[1])["c1"]
        self.assertEqual(result["count"], 0)  # never converted

    def test_specific_feature(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"features": ["balcony"]})),
            text("The Solstice Residence and The Atelier Residence have balconies."),
        ]
        self.chat("Which homes have a balcony?")
        result = tool_results(self.groq.calls[1])["c1"]
        self.assertEqual({p["id"] for p in result["properties"]}, {"NOVA-002", "NOVA-004"})

    def test_no_matching_properties(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Paris", "bedrooms": 3})),
            text("I couldn't find any homes in Paris with 3 or more bedrooms."),
        ]
        res = self.chat("3-bed homes in Paris?")
        self.assertEqual(res.status_code, 200)
        result = tool_results(self.groq.calls[1])["c1"]
        self.assertEqual(result["count"], 0)
        self.assertEqual(result["properties"], [])
        self.assertEqual(result["message"], "No available properties match these filters.")
        # Alternatives come from the catalogue, not from the model's imagination.
        self.assertEqual(result["catalogue_overview"], {
            "available_listings": 7,
            "cities": ["Comporta", "Dubai", "London"],
            "locations": ["Belgravia, London", "Comporta, Portugal", "Demo Downtown District",
                          "Demo Garden District", "Demo Marina District",
                          "Demo Waterfront District", "Son Vida, Mallorca"],
            "property_types": ["apartment", "villa"],
            "transaction_types": ["rent", "sale"],
            "currencies": ["AED", "EUR", "GBP"],
        })

    def test_tool_result_carries_slug_but_not_image(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Mallorca"})),
            text("The Sol House is in Son Vida, Mallorca."),
        ]
        self.chat("Anything in Mallorca?")
        [listing] = tool_results(self.groq.calls[1])["c1"]["properties"]
        self.assertEqual(listing["id"], "NOVA-005")
        self.assertEqual(listing["slug"], "the-sol-house")
        self.assertEqual(listing["availability"], "For sale")
        self.assertIsNone(listing["property_type"])  # passed on as "not recorded"
        self.assertNotIn("image", listing)
        self.assertNotIn("status", listing)

    def test_follow_up_about_a_returned_property(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            text("We have The Meridian Villa and The Palm Courtyard."),
            text("The Palm Courtyard has 5 bedrooms."),
        ]
        cid = self.chat("Villas in Dubai?").json()["conversation_id"]
        res = self.chat("Which one has more bedrooms?", cid)
        self.assertEqual(res.status_code, 200)

        follow_up = self.groq.calls[2]["messages"]
        roles = [m["role"] for m in follow_up]
        self.assertEqual(roles, ["system", "user", "assistant", "tool", "assistant", "user"])
        # The earlier tool result, with the property's real details, is in context.
        earlier = json.loads(follow_up[3]["content"])
        palm = next(p for p in earlier["properties"] if p["id"] == "NOVA-003")
        self.assertEqual(palm["bedrooms"], 5)
        self.assertEqual(follow_up[3]["tool_call_id"], follow_up[2]["tool_calls"][0]["id"])

    def test_multiple_tool_calls_in_one_response(self):
        self.groq.script = [
            tool_calls(
                ("a", "search_properties", {"transaction_type": "rent"}),
                ("b", "search_properties", {"transaction_type": "sale", "bedrooms": 5}),
            ),
            text("One rental, and one 5-bedroom home for sale."),
        ]
        self.assertEqual(self.chat("Rentals, and 5-bed homes to buy?").status_code, 200)
        messages = self.groq.calls[1]["messages"]
        self.assertEqual([m.get("tool_call_id") for m in messages if m["role"] == "tool"], ["a", "b"])
        results = tool_results(self.groq.calls[1])
        self.assertEqual([p["id"] for p in results["a"]["properties"]], ["NOVA-004"])
        self.assertEqual([p["id"] for p in results["b"]["properties"]], ["NOVA-003"])

    def test_tool_rounds_are_limited(self):
        search = tool_calls(("x", "search_properties", {"city": "Dubai"}))
        self.groq.script = [search] * main.MAX_TOOL_ROUNDS + [text("Here is what I found.")]
        res = self.chat("Search forever")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(self.groq.calls), main.MAX_TOOL_ROUNDS + 1)
        self.assertEqual(self.groq.calls[-1]["tool_choice"], "none")

    def test_history_trimming_never_splits_a_turn(self):
        cid = None
        for i in range(main.MAX_HISTORY_TURNS + 3):
            self.groq.script = [
                tool_calls((f"c{i}", "search_properties", {"city": "Dubai"})),
                text(f"answer {i}"),
            ]
            cid = self.chat(f"question {i}", cid).json()["conversation_id"]
        turns = main.conversations[cid]["turns"]
        self.assertGreaterEqual(len(turns), 1)
        self.assertLessEqual(len(turns), main.MAX_HISTORY_TURNS)
        self.assertLessEqual(main._turns_size(turns), main.MAX_HISTORY_CHARS)
        self.assertEqual(turns[-1][0]["content"], f"question {main.MAX_HISTORY_TURNS + 2}")
        for turn in turns:
            self.assertEqual([m["role"] for m in turn], ["user", "assistant", "tool", "assistant"])
        # The history Groq receives starts with a visitor message, never an
        # orphaned tool result.
        self.chat("one more", cid)
        self.assertEqual(self.groq.calls[-1]["messages"][1]["role"], "user")

    def test_history_turn_cap_without_tools(self):
        cid = self.chat("start").json()["conversation_id"]
        for i in range(15):
            self.chat(f"m{i}", cid)
        self.assertEqual(len(main.conversations[cid]["turns"]), main.MAX_HISTORY_TURNS)


class MalformedToolCallTests(BackendTestCase):
    def run_args(self, raw):
        self.groq.script = [tool_calls(("c1", "search_properties", raw)), text("Sorry.")]
        self.assertEqual(self.chat("search").status_code, 200)
        return tool_results(self.groq.calls[1])["c1"]

    def test_invalid_json(self):
        self.assertEqual(self.run_args('{"city": "Dubai"'),
                         {"error": "The tool arguments were not valid JSON."})

    def test_not_an_object(self):
        self.assertEqual(self.run_args('["Dubai"]'),
                         {"error": "The tool arguments must be a JSON object."})

    def test_unknown_parameter(self):
        result = self.run_args({"city": "Dubai", "has_helipad": True})
        self.assertEqual(result["error"], "Invalid search arguments.")
        self.assertIn("has_helipad", " ".join(result["details"]))

    def test_bad_values(self):
        for args in (
            {"transaction_type": "lease"},
            {"bedrooms": -1},
            {"min_price": 10, "max_price": 5, "currency": "AED"},
            {"max_price": 100, "currency": "dirhams"},
            {"features": "pool"},
        ):
            with self.subTest(args=args):
                self.assertEqual(self.run_args(args)["error"], "Invalid search arguments.")

    def test_nulls_and_blanks_are_ignored(self):
        result = self.run_args({"city": "Dubai", "property_type": "", "bedrooms": None,
                                "features": []})
        self.assertEqual(result["filters_used"], {"city": "Dubai"})
        self.assertEqual(result["count"], 4)

    def test_unknown_tool(self):
        self.groq.script = [tool_calls(("c1", "delete_everything", {})), text("Sorry.")]
        self.chat("hi")
        self.assertIn("Unknown tool", tool_results(self.groq.calls[1])["c1"]["error"])

    def test_catalogue_unavailable(self):
        from services import property_service

        original = property_service.PROPERTIES_FILE
        property_service.PROPERTIES_FILE = original.with_name("missing.json")
        try:
            result = execute_tool_call("search_properties", '{"city": "Dubai"}')
        finally:
            property_service.PROPERTIES_FILE = original
        self.assertEqual(result, {"error": "The property catalogue is unavailable right now."})


class GroqErrorTests(BackendTestCase):
    def test_error_on_first_call(self):
        self.groq.script = [RuntimeError("Groq is down")]
        self.assertEqual(self.chat("hi").status_code, 502)
        self.assertEqual(len(main.conversations), 0)

    def test_error_after_a_tool_call_stores_nothing(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai"})),
            RuntimeError("Groq is down"),
        ]
        self.assertEqual(self.chat("Dubai homes?").status_code, 502)
        self.assertEqual(len(main.conversations), 0)

    def test_tool_use_failed_is_retried_once(self):
        self.groq.script = [bad_request("tool_use_failed"), text("Recovered.")]
        res = self.chat("hi")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["reply"], "Recovered.")
        self.assertEqual(len(self.groq.calls), 2)

    def test_tool_use_failed_twice_is_502(self):
        self.groq.script = [bad_request("tool_use_failed"), bad_request("tool_use_failed")]
        self.assertEqual(self.chat("hi").status_code, 502)
        self.assertEqual(len(self.groq.calls), 2)

    def test_other_bad_request_is_not_retried(self):
        self.groq.script = [bad_request("invalid_request_error")]
        self.assertEqual(self.chat("hi").status_code, 502)
        self.assertEqual(len(self.groq.calls), 1)

    def test_empty_reply_is_502(self):
        self.groq.script = [text("")]
        self.assertEqual(self.chat("hi").status_code, 502)

    def test_request_budget(self):
        def slow_search(**kwargs):
            self.clock.now += main.REQUEST_BUDGET_SECONDS  # this call used the whole budget
            return tool_calls(("c1", "search_properties", {"city": "Dubai"}))

        self.groq.chat.completions.create = slow_search
        self.assertEqual(self.chat("hi").status_code, 502)
        self.assertEqual(len(main.conversations), 0)

    def test_short_rate_limit_is_waited_out_once(self):
        self.groq.script = [fakes.rate_limited(0.3), text("After the wait.")]
        res = self.chat("hi")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.clock.slept, [0.3])
        self.assertEqual(len(self.groq.calls), 2)

    def test_long_or_unknown_rate_limit_fails_fast(self):
        for wait in (18, None):
            with self.subTest(retry_after=wait):
                self.groq.calls.clear()
                self.clock.slept.clear()
                self.groq.script = [fakes.rate_limited(wait)]
                self.assertEqual(self.chat("hi").status_code, 502)
                self.assertEqual(self.clock.slept, [])
                self.assertEqual(len(self.groq.calls), 1)

    def test_repeated_rate_limit_is_502(self):
        self.groq.script = [fakes.rate_limited(0.5), fakes.rate_limited(0.5)]
        self.assertEqual(self.chat("hi").status_code, 502)
        self.assertEqual(len(self.groq.calls), 2)

    def test_each_call_gets_the_remaining_time(self):
        self.chat("hi")
        self.assertLessEqual(self.groq.calls[0]["timeout"], 45.0)
