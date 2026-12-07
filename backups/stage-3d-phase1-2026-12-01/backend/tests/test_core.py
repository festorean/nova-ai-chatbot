"""Paths, catalogue service, conversation memory and /leads (no network)."""

from pathlib import Path

from tests import fakes
from tests.base import BACKEND_DIR, BackendTestCase

import main
from services import lead_service, property_service


class PathTests(BackendTestCase):
    def test_main_uses_services_lead_service(self):
        self.assertIs(main.save_lead, lead_service.save_lead)

    def test_lead_service_reads_backend_env_and_credentials(self):
        self.assertEqual(lead_service.BASE_DIR, BACKEND_DIR)
        self.assertTrue(lead_service.SHEET_ID and lead_service.CREDENTIALS_FILE)
        credentials = Path(fakes.opened["credentials"])
        self.assertEqual(credentials.parent, BACKEND_DIR / "credentials")
        self.assertTrue(credentials.exists())

    def test_catalogue_path(self):
        self.assertEqual(property_service.BASE_DIR, BACKEND_DIR)
        self.assertEqual(
            property_service.PROPERTIES_FILE, BACKEND_DIR / "data" / "properties.json"
        )
        self.assertTrue(property_service.PROPERTIES_FILE.exists())


FRONTEND_PUBLIC = BACKEND_DIR.parent / "frontend" / "frontend" / "public"

EXPECTED_IDS = [
    "NOVA-005", "NOVA-006", "NOVA-007",  # website homes
    "NOVA-001", "NOVA-002", "NOVA-003", "NOVA-004",  # Dubai listings
]

# The website's own values (frontend src/content/properties.ts before the
# catalogue was unified). The canonical records must keep every one.
WEBSITE_HOMES = {
    "NOVA-005": dict(slug="the-sol-house", title="The Sol House", location="Son Vida, Mallorca",
                     price=4850000, currency="EUR", availability="For sale",
                     bedrooms=4, bathrooms=5, area=420, image="/images/hero-sol-house.jpg"),
    "NOVA-006": dict(slug="the-belgravia-residence", title="The Belgravia Residence",
                     location="Belgravia, London", price=7250000, currency="GBP",
                     availability="Exclusive", bedrooms=5, bathrooms=4, area=365,
                     image="/images/belgravia-residence.jpg"),
    "NOVA-007": dict(slug="casa-da-luz", title="Casa da Luz", location="Comporta, Portugal",
                     price=3950000, currency="EUR", availability="For sale",
                     bedrooms=4, bathrooms=4, area=310, image="/images/casa-da-luz.jpg"),
}


class CatalogueTests(BackendTestCase):
    def setUp(self):
        super().setUp()
        self.catalogue = property_service.load_properties()
        self.by_id = {p["id"]: p for p in self.catalogue}

    def test_seven_unique_properties(self):
        self.assertEqual([p["id"] for p in self.catalogue], EXPECTED_IDS)
        self.assertEqual(len({p["slug"] for p in self.catalogue}), 7)

    def test_every_property_is_a_demonstration(self):
        for p in self.catalogue:
            with self.subTest(p["id"]):
                self.assertIs(p["demo_listing"], True)

    def test_website_values_are_kept(self):
        for pid, expected in WEBSITE_HOMES.items():
            p = self.by_id[pid]
            with self.subTest(pid):
                for key in ("slug", "title", "location", "price", "currency",
                            "availability", "bedrooms", "bathrooms", "area"):
                    self.assertEqual(p[key], expected[key], key)
                self.assertEqual(p["area_unit"], "sqm")
                self.assertEqual(p["image"]["src"], expected["image"])

    def test_facts_the_website_never_stated_stay_empty(self):
        for pid in WEBSITE_HOMES:
            p = self.by_id[pid]
            with self.subTest(pid):
                self.assertIsNone(p["property_type"])
                self.assertIsNone(p["description"])
                self.assertEqual(p["features"], [])
        self.assertIsNone(self.by_id["NOVA-006"]["transaction_type"])  # "Exclusive" is not sale/rent

    def test_every_image_exists_with_metadata(self):
        for p in self.catalogue:
            image = p["image"]
            with self.subTest(p["id"]):
                self.assertTrue((FRONTEND_PUBLIC / image["src"].lstrip("/")).is_file(), image["src"])
                self.assertTrue(image["alt"].strip())
                self.assertIsInstance(image["width"], int)
                self.assertIsInstance(image["height"], int)

    def test_rental_period_kept(self):
        self.assertEqual(self.by_id["NOVA-004"]["price_period"], "year")
        self.assertNotIn("price_period", self.by_id["NOVA-001"])


class PropertyServiceTests(BackendTestCase):
    def test_loads_catalogue(self):
        properties = property_service.load_properties()
        self.assertIsInstance(properties, list)
        self.assertEqual(len(properties), 7)

    def test_get_property_by_id(self):
        first = property_service.load_properties()[0]
        self.assertEqual(property_service.get_property_by_id(first["id"]), first)
        self.assertIsNone(property_service.get_property_by_id("NO-SUCH-ID"))

    def test_search_filters(self):
        dubai = property_service.search_properties(city="Dubai")
        self.assertEqual({p["id"] for p in dubai}, {"NOVA-001", "NOVA-002", "NOVA-003", "NOVA-004"})
        cheap = property_service.search_properties(max_price=2200000, currency="AED")
        self.assertEqual({p["id"] for p in cheap}, {"NOVA-002", "NOVA-004"})
        self.assertEqual(property_service.search_properties(bedrooms=999), [])

    def test_place_is_found_in_location_too(self):
        def ids(**filters):
            return [p["id"] for p in property_service.search_properties(**filters)]

        self.assertEqual(ids(city="Mallorca"), ["NOVA-005"])
        self.assertEqual(ids(city="london"), ["NOVA-006"])
        self.assertEqual(ids(city="Portugal"), ["NOVA-007"])
        self.assertEqual(ids(city="Paris"), [])

    def test_unrecorded_facts_never_match_a_filter(self):
        sale = {p["id"] for p in property_service.search_properties(transaction_type="sale")}
        self.assertNotIn("NOVA-006", sale)  # transaction type not recorded
        self.assertIn("NOVA-005", sale)
        villas = {p["id"] for p in property_service.search_properties(property_type="villa")}
        self.assertEqual(villas, {"NOVA-001", "NOVA-003"})

    def test_currency_filter_never_mixes_currencies(self):
        eur = property_service.search_properties(max_price=5000000, currency="EUR")
        self.assertEqual({p["id"] for p in eur}, {"NOVA-005", "NOVA-007"})
        self.assertTrue(all(p["currency"] == "EUR" for p in eur))

    def test_feature_matches_within_listed_feature(self):
        ids = {p["id"] for p in property_service.search_properties(features=["Garden"])}
        self.assertEqual(ids, {"NOVA-001", "NOVA-003"})  # "Landscaped garden", "Large landscaped garden"
        exact = property_service.search_properties(features=["Private swimming pool"])
        self.assertEqual({p["id"] for p in exact}, {"NOVA-001", "NOVA-003"})


class ConversationMemoryTests(BackendTestCase):
    def test_same_id_reused_and_history_sent(self):
        first = self.chat("hello").json()
        second = self.chat("again", first["conversation_id"]).json()
        self.assertEqual(second["conversation_id"], first["conversation_id"])
        sent = self.groq.calls[1]["messages"]
        self.assertEqual([m["role"] for m in sent], ["system", "user", "assistant", "user"])
        self.assertEqual(self.groq.calls[1]["max_tokens"], 1024)

    def test_prompt_rules(self):
        prompt = main.NOVA_SYSTEM_PROMPT
        self.assertIn("Never assume a currency", prompt)
        self.assertIn("Never invent properties", prompt)
        self.assertIn("search_properties", prompt)
        self.assertNotIn("no verified property catalogue", prompt)

    def test_history_capped_by_turns(self):
        cid = self.chat("start").json()["conversation_id"]
        for i in range(15):
            self.chat(f"m{i}", cid)
        self.assertEqual(len(main.conversations[cid]["turns"]), main.MAX_HISTORY_TURNS)

    def test_expired_conversation_starts_fresh(self):
        cid = self.chat("start").json()["conversation_id"]
        self.clock.now += main.CONVERSATION_TTL_SECONDS + 1
        data = self.chat("after expiry", cid).json()
        self.assertNotEqual(data["conversation_id"], cid)
        self.assertNotIn(cid, main.conversations)
        self.assertEqual(len(self.groq.calls[-1]["messages"]), 2)  # system + user

    def test_store_capped(self):
        main.MAX_CONVERSATIONS = 5
        for i in range(8):
            self.chat(f"new {i}")
        self.assertEqual(len(main.conversations), 5)

    def test_request_validation(self):
        self.assertEqual(self.chat("   ").status_code, 400)
        self.assertEqual(self.chat("x", "a" * 65).status_code, 422)

    def test_groq_failure_is_502_and_nothing_stored(self):
        self.groq.script = [RuntimeError("simulated Groq outage")]
        self.assertEqual(self.chat("hi").status_code, 502)
        self.assertEqual(len(main.conversations), 0)


class LeadTests(BackendTestCase):
    LEAD = {
        "full_name": "Test Person", "email": "t@example.com", "phone": "0123456789",
        "property_interest": "Flat", "preferred_location": "Lisbon", "budget": "500k",
        "purchase_timeline": "3 months", "conversion_summary": "Wants a flat",
        "consent": False,
    }

    def test_no_consent_is_rejected(self):
        self.assertEqual(self.client.post("/leads", json=self.LEAD).status_code, 400)
        self.assertEqual(fakes.appended_rows, [])

    def test_invalid_payload(self):
        self.assertEqual(self.client.post("/leads", json={"full_name": "A"}).status_code, 422)

    def test_saved_row(self):
        res = self.client.post("/leads", json={**self.LEAD, "consent": True})
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["success"])
        row, mode = fakes.appended_rows[-1]
        # The original 12-field payload still saves, now into 15 columns with
        # the three viewing columns left empty.
        self.assertEqual(len(row), 15)
        self.assertEqual(row[0], body["lead_id"])
        self.assertEqual(row[2:9], ["Test Person", "t@example.com", "0123456789",
                                    "Flat", "Lisbon", "500k", "3 months"])
        self.assertEqual(row[9:12], ["New", "Wants a flat", "Yes"])
        self.assertEqual(row[12:], ["", "", ""])
        # Stored exactly as typed: never interpreted as a number or formula.
        self.assertEqual(mode, "RAW")

    def test_sheets_failure_is_502(self):
        original = lead_service.worksheet.append_row

        def broken(row, value_input_option=None):
            raise RuntimeError("simulated Sheets outage")

        lead_service.worksheet.append_row = broken
        try:
            res = self.client.post("/leads", json={**self.LEAD, "consent": True})
        finally:
            lead_service.worksheet.append_row = original
        self.assertEqual(res.status_code, 502)
