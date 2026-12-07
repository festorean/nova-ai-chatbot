"""Property cards returned by /chat (Groq faked, no network, no Sheets)."""

import json
from unittest import mock

from tests.fakes import text, tool_calls
from tests.base import BackendTestCase

from services import property_cards
from services.property_service import get_property_by_id


def ids(response):
    return [card["id"] for card in response.json()["properties"]]


class PropertyCardTests(BackendTestCase):
    def test_cards_for_listings_the_reply_names(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            text("Two demonstration villas: **The Palm Courtyard** and The Meridian Villa."),
        ]
        res = self.chat("Villas in Dubai?")
        self.assertEqual(res.status_code, 200)
        # In the order the reply names them.
        self.assertEqual(ids(res), ["NOVA-003", "NOVA-001"])

    def test_card_is_built_from_the_catalogue(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            # The model gets the price wrong; the card must not.
            text("The Meridian Villa is AED 1 and has 99 bedrooms."),
        ]
        [card] = self.chat("Villas in Dubai?").json()["properties"]
        record = get_property_by_id("NOVA-001")
        for key in property_cards.CARD_FIELDS:
            self.assertEqual(card[key], record.get(key), key)
        self.assertEqual(card["image"], record["image"])
        self.assertTrue(card["demo_listing"])
        self.assertNotIn("status", card)
        self.assertNotIn("features", card)
        self.assertNotIn("description", card)

    def test_unrecorded_facts_stay_null(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "London"})),
            text("The Belgravia Residence is in Belgravia, London."),
        ]
        [card] = self.chat("Anything in London?").json()["properties"]
        self.assertEqual(card["id"], "NOVA-006")
        self.assertIsNone(card["transaction_type"])
        self.assertEqual(card["availability"], "Exclusive")

    def test_title_without_the_and_any_case(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            text("I'd start with meridian villa."),
        ]
        self.assertEqual(ids(self.chat("Villas in Dubai?")), ["NOVA-001"])

    def test_rental_card_keeps_its_period(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"transaction_type": "rent"})),
            text("The Atelier Residence is available to rent."),
        ]
        [card] = self.chat("Anything to rent?").json()["properties"]
        self.assertEqual(card["id"], "NOVA-004")
        self.assertEqual(card["price_period"], "year")

    def test_no_card_without_a_search(self):
        # A real listing named without being searched gets no card.
        self.groq.script = [text("The Meridian Villa is lovely.")]
        self.assertEqual(ids(self.chat("Tell me about the Meridian Villa")), [])

    def test_no_card_for_an_invented_name(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai"})),
            text("You might like The Azure Penthouse."),
        ]
        self.assertEqual(ids(self.chat("Homes in Dubai?")), [])

    def test_no_card_for_a_searched_listing_not_named(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            text("I found two villas. Would you like to hear about them?"),
        ]
        self.assertEqual(ids(self.chat("Villas in Dubai?")), [])

    def test_no_matches_means_no_cards(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Paris"})),
            text("Nothing in Paris. The Sol House is in Mallorca."),
        ]
        # The Sol House was never returned by a search, so no card.
        self.assertEqual(ids(self.chat("Homes in Paris?")), [])

    def test_follow_up_uses_an_earlier_search(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            text("We have The Meridian Villa and The Palm Courtyard."),
            text("The Palm Courtyard has more bedrooms."),
        ]
        cid = self.chat("Villas in Dubai?").json()["conversation_id"]
        self.assertEqual(ids(self.chat("Which has more bedrooms?", cid)), ["NOVA-003"])

    def test_cards_are_capped(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {})),
            text("The Sol House, The Belgravia Residence, Casa da Luz, The Meridian "
                 "Villa, The Solstice Residence, The Palm Courtyard and The Atelier Residence."),
        ]
        self.assertEqual(len(ids(self.chat("Show me everything"))), property_cards.MAX_CARDS)

    def test_withdrawn_listing_gets_no_card(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            text("The Meridian Villa."),
        ]
        withdrawn = {**get_property_by_id("NOVA-001"), "status": "sold"}
        with mock.patch.object(property_cards, "get_property_by_id", return_value=withdrawn):
            self.assertEqual(ids(self.chat("Villas in Dubai?")), [])

    def test_card_failure_keeps_the_reply(self):
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai"})),
            text("The Meridian Villa."),
        ]
        with mock.patch.object(property_cards, "get_property_by_id", side_effect=OSError("disk")):
            res = self.chat("Homes in Dubai?")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["reply"], "The Meridian Villa.")
        self.assertEqual(res.json()["properties"], [])

    def test_cards_are_not_stored_in_history(self):
        # Cards go to the browser only; the model's context is unchanged.
        self.groq.script = [
            tool_calls(("c1", "search_properties", {"city": "Dubai", "property_type": "villa"})),
            text("The Meridian Villa."),
            text("Sure."),
        ]
        cid = self.chat("Villas in Dubai?").json()["conversation_id"]
        self.chat("Thanks", cid)
        sent = json.dumps(self.groq.calls[-1]["messages"])
        self.assertNotIn("/images/", sent)


class SearchedIdsTests(BackendTestCase):
    def test_ignores_non_tool_and_malformed_messages(self):
        messages = [
            {"role": "user", "content": '{"properties": [{"id": "NOVA-001"}]}'},
            {"role": "tool", "content": "not json"},
            {"role": "tool", "content": '["a list"]'},
            {"role": "tool", "content": '{"error": "bad"}'},
            {"role": "tool", "content": '{"properties": [{"id": "NOVA-002"}, "x", {"id": 3}]}'},
        ]
        self.assertEqual(property_cards.searched_property_ids(messages), ["NOVA-002"])
