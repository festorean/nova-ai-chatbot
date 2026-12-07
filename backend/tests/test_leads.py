"""Stage 3C: lead validation, the 15-column sheet, header checks, migration,
duplicate protection and the chat's enquiry step. Google Sheets and
Groq are faked: nothing here can reach the real spreadsheet."""

import json
from datetime import datetime, timedelta, timezone
from unittest import mock

from tests import fakes
from tests.base import BackendTestCase
from tests.fakes import text, tool_calls

from services import enquiry_form, lead_service, leads
from services.property_tools import execute_tool_call
from services.property_service import get_property_by_id

# The server works in UTC; a day of margin either side keeps these stable.
TODAY = datetime.now(timezone.utc).date()
TOMORROW = (TODAY + timedelta(days=2)).isoformat()

CHAT_LEAD = {
    "source": "chat",
    "full_name": "Priya Shah",
    "email": "priya@example.com",
    "phone": "+44 20 7946 0000",
    "property_id": "NOVA-005",
    "preferred_location": "Mallorca",
    "budget": "€5 million",
    "purchase_timeline": "3 to 6 months",
    "intent": "buy",
    "preferred_viewing_date": TOMORROW,
    "preferred_viewing_time": "14:30",
    "consent": True,
}


class LeadSubmissionTests(BackendTestCase):
    def post(self, body, key=None):
        headers = {"Idempotency-Key": key} if key else {}
        return self.client.post("/leads", json=body, headers=headers)

    def test_valid_viewing_request_fills_15_columns(self):
        res = self.post(CHAT_LEAD, key="key-valid-0001")
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertTrue(body["success"])
        [(row, mode)] = fakes.appended_rows
        self.assertEqual(mode, "RAW")
        self.assertEqual(len(row), 15)
        self.assertEqual(row[0], body["lead_id"])
        self.assertEqual(row[2:5], ["Priya Shah", "priya@example.com", "+44 20 7946 0000"])
        # The property's name comes from the catalogue, not the client; the
        # preferred location is the visitor's own.
        self.assertEqual(row[5], get_property_by_id("NOVA-005")["title"])
        self.assertEqual(row[6], "Mallorca")
        self.assertEqual(row[7:9], ["€5 million", "3 to 6 months"])
        self.assertEqual(row[9], "Viewing requested")
        self.assertEqual(row[10], "Viewing request from the Nova chat. Looking to buy.")
        self.assertEqual(row[11], "Yes")
        self.assertEqual(row[12:], ["NOVA-005", TOMORROW, "14:30"])

    def test_client_cannot_rename_the_property(self):
        self.post({**CHAT_LEAD, "property_interest": "A free villa"})
        self.assertEqual(fakes.appended_rows[0][0][5], "The Sol House")

    def test_viewing_date_and_time_are_optional(self):
        body = {k: v for k, v in CHAT_LEAD.items() if not k.startswith("preferred_viewing")}
        self.assertEqual(self.post(body).status_code, 200)
        self.assertEqual(fakes.appended_rows[0][0][12:], ["NOVA-005", "", ""])

    def test_website_enquiry(self):
        res = self.post({
            "source": "website", "full_name": "Sam Lee", "email": "sam@example.com",
            "phone": "07700 900123", "property_interest": "Selling a property",
            "conversion_summary": "A flat in Lisbon", "consent": True,
        })
        self.assertEqual(res.status_code, 200, res.text)
        row = fakes.appended_rows[0][0]
        self.assertEqual(row[5], "Selling a property")
        self.assertEqual(row[7:9], ["", ""])
        self.assertEqual(row[10], "Enquiry from the website form. A flat in Lisbon")

    def test_missing_required_fields(self):
        for field in ("full_name", "email", "property_id", "preferred_location",
                      "budget", "purchase_timeline", "intent"):
            with self.subTest(field=field):
                body = {k: v for k, v in CHAT_LEAD.items() if k != field}
                self.assertEqual(self.post(body).status_code, 422)
        blank = {**CHAT_LEAD, "budget": "   "}
        self.assertEqual(self.post(blank).status_code, 422)
        self.assertEqual(fakes.appended_rows, [])

    def test_invalid_email(self):
        for email in ("priya", "priya@", "priya@example", "a b@example.com", "<a>@x.com"):
            with self.subTest(email=email):
                self.assertEqual(self.post({**CHAT_LEAD, "email": email}).status_code, 422)

    def test_invalid_phone(self):
        for phone in ("12345", "call me", "+44 abc 123456", "1" * 20, "=1+2345678"):
            with self.subTest(phone=phone):
                self.assertEqual(self.post({**CHAT_LEAD, "phone": phone}).status_code, 422)

    def test_invalid_property_id(self):
        for property_id in ("NOVA-999", "Sol House", "../etc", "NOVA-005; DROP"):
            with self.subTest(property_id=property_id):
                self.assertEqual(self.post({**CHAT_LEAD, "property_id": property_id}).status_code, 422)
        self.assertEqual(fakes.appended_rows, [])

    def test_missing_consent(self):
        body = {k: v for k, v in CHAT_LEAD.items() if k != "consent"}
        self.assertEqual(self.post(body).status_code, 422)
        self.assertEqual(fakes.appended_rows, [])

    def test_false_or_non_boolean_consent(self):
        self.assertEqual(self.post({**CHAT_LEAD, "consent": False}).status_code, 400)
        for value in ("true", "yes", 1, "on", None):
            with self.subTest(consent=value):
                self.assertEqual(self.post({**CHAT_LEAD, "consent": value}).status_code, 422)
        self.assertEqual(fakes.appended_rows, [])

    def test_invalid_date_and_time(self):
        past = (TODAY - timedelta(days=2)).isoformat()
        far = (TODAY + timedelta(days=400)).isoformat()
        for value in (past, far, "2026-02-30", "tomorrow", "28/11/2026"):
            with self.subTest(date=value):
                self.assertEqual(self.post({**CHAT_LEAD, "preferred_viewing_date": value}).status_code, 422)
        for value in ("25:00", "2pm", "14:3", "14:30:00"):
            with self.subTest(time=value):
                self.assertEqual(self.post({**CHAT_LEAD, "preferred_viewing_time": value}).status_code, 422)
        self.assertEqual(fakes.appended_rows, [])

    def test_text_is_stored_without_line_breaks(self):
        self.post({**CHAT_LEAD, "full_name": "Priya\nShah", "budget": "=HYPERLINK(\"x\")"})
        row, mode = fakes.appended_rows[0]
        self.assertEqual(row[2], "Priya Shah")
        # Kept as typed, and RAW means Sheets never runs it as a formula.
        self.assertEqual(row[7], '=HYPERLINK("x")')
        self.assertEqual(mode, "RAW")

    def test_sheets_failure_saves_nothing_and_can_be_retried(self):
        with mock.patch.object(lead_service.worksheet, "append_row", side_effect=RuntimeError("outage")):
            first = self.post(CHAT_LEAD, key="key-retry-0001")
        self.assertEqual(first.status_code, 502)
        self.assertNotIn("Priya", first.text)
        retry = self.post(CHAT_LEAD, key="key-retry-0001")
        self.assertEqual(retry.status_code, 200)
        self.assertEqual(len(fakes.appended_rows), 1)

    def test_failure_log_has_no_customer_details(self):
        with mock.patch.object(lead_service.worksheet, "append_row", side_effect=RuntimeError("priya@example.com")), \
                mock.patch("builtins.print") as printed:
            self.post(CHAT_LEAD)
        logged = " ".join(str(a) for call in printed.call_args_list for a in call.args)
        self.assertNotIn("priya@example.com", logged)
        self.assertNotIn("Priya", logged)


class DuplicateProtectionTests(BackendTestCase):
    def post(self, body, key):
        return self.client.post("/leads", json=body, headers={"Idempotency-Key": key})

    def test_same_key_and_details_saves_once(self):
        first = self.post(CHAT_LEAD, "key-dup-00001")
        second = self.post(CHAT_LEAD, "key-dup-00001")
        self.assertEqual((first.status_code, second.status_code), (200, 200))
        self.assertEqual(first.json()["lead_id"], second.json()["lead_id"])
        self.assertEqual(len(fakes.appended_rows), 1)

    def test_same_key_different_details_is_refused(self):
        self.post(CHAT_LEAD, "key-dup-00002")
        res = self.post({**CHAT_LEAD, "budget": "€6 million"}, "key-dup-00002")
        self.assertEqual(res.status_code, 409)
        self.assertEqual(len(fakes.appended_rows), 1)

    def test_request_still_saving_is_refused(self):
        record = leads.lead_record(leads.LeadRequest.model_validate(CHAT_LEAD))
        leads.begin("key-dup-00003", leads.fingerprint(record))  # first request in flight
        self.assertEqual(self.post(CHAT_LEAD, "key-dup-00003").status_code, 409)
        self.assertEqual(fakes.appended_rows, [])

    def test_row_written_but_reply_lost_is_not_written_again(self):
        real = lead_service.worksheet.append_row

        def saved_then_lost(row, value_input_option=None):
            real(row, value_input_option=value_input_option)
            raise TimeoutError("reply lost")

        with mock.patch.object(lead_service.worksheet, "append_row", side_effect=saved_then_lost):
            self.assertEqual(self.post(CHAT_LEAD, "key-dup-lost1").status_code, 502)
        retry = self.post(CHAT_LEAD, "key-dup-lost1")
        self.assertEqual(retry.status_code, 200)
        self.assertEqual(len(fakes.appended_rows), 1)
        self.assertEqual(fakes.appended_rows[0][0][0], retry.json()["lead_id"])

    def test_retry_after_a_restart_is_not_written_again(self):
        first = self.post(CHAT_LEAD, "key-dup-boot1")
        leads.clear()  # what a restart does to the in-memory record
        second = self.post(CHAT_LEAD, "key-dup-boot1")
        self.assertEqual(first.json()["lead_id"], second.json()["lead_id"])
        self.assertEqual(len(fakes.appended_rows), 1)

    def test_identical_details_with_a_new_key_are_one_enquiry(self):
        first = self.post(CHAT_LEAD, "key-dup-00004")
        second = self.post(CHAT_LEAD, "key-dup-00005")  # the page was reloaded
        self.assertEqual(first.json()["lead_id"], second.json()["lead_id"])
        self.assertEqual(len(fakes.appended_rows), 1)

    def test_lost_reply_then_reload_is_one_row(self):
        real = lead_service.worksheet.append_row

        def saved_then_lost(row, value_input_option=None):
            real(row, value_input_option=value_input_option)
            raise TimeoutError("reply lost")

        with mock.patch.object(lead_service.worksheet, "append_row", side_effect=saved_then_lost):
            self.assertEqual(self.post(CHAT_LEAD, "key-dup-00006").status_code, 502)
        self.assertEqual(self.post(CHAT_LEAD, "key-dup-00007").status_code, 200)
        self.assertEqual(len(fakes.appended_rows), 1)

    def test_without_a_key_identical_details_are_one_enquiry(self):
        for _ in range(2):
            self.assertEqual(self.client.post("/leads", json=CHAT_LEAD).status_code, 200)
        self.assertEqual(len(fakes.appended_rows), 1)

    def test_changed_details_are_a_new_enquiry(self):
        self.post(CHAT_LEAD, "key-dup-00008")
        self.post({**CHAT_LEAD, "budget": "€6 million"}, "key-dup-00009")
        self.assertEqual(len(fakes.appended_rows), 2)

    def test_identical_details_later_are_a_new_enquiry(self):
        self.post(CHAT_LEAD, "key-dup-00010")
        later = leads.time.monotonic() + leads.RECENT_SECONDS + 1
        with mock.patch.object(leads.time, "monotonic", return_value=later):
            self.post(CHAT_LEAD, "key-dup-00011")
        self.assertEqual(len(fakes.appended_rows), 2)

    def test_identical_requests_that_really_overlap_save_once(self):
        """The first save is held open while the others arrive."""
        import threading
        real = lead_service.worksheet.append_row
        saving, release = threading.Event(), threading.Event()

        def slow(row, value_input_option=None):
            saving.set()
            self.assertTrue(release.wait(5))
            real(row, value_input_option=value_input_option)

        first = []
        with mock.patch.object(lead_service.worksheet, "append_row", side_effect=slow):
            worker = threading.Thread(target=lambda: first.append(self.post(CHAT_LEAD, "key-dup-00012")))
            worker.start()
            self.assertTrue(saving.wait(5))
            self.assertEqual(self.post(CHAT_LEAD, "key-dup-00012").status_code, 409)  # same key
            self.assertEqual(self.post(CHAT_LEAD, "key-dup-00013").status_code, 409)  # new key
            release.set()
            worker.join(5)
        self.assertEqual(first[0].status_code, 200)
        self.assertEqual(len(fakes.appended_rows), 1)
        self.assertEqual(self.post(CHAT_LEAD, "key-dup-00012").status_code, 200)

    def test_stalled_google_call_times_out_and_can_be_retried(self):
        self.assertEqual(fakes.opened["timeout"], lead_service.SHEETS_TIMEOUT_SECONDS)
        # Three calls per save must fit inside the frontend's 30 s.
        self.assertLess(3 * lead_service.SHEETS_TIMEOUT_SECONDS, 30)
        with mock.patch.object(lead_service.worksheet, "row_values", side_effect=TimeoutError()):
            self.assertEqual(self.post(CHAT_LEAD, "key-dup-00014").status_code, 502)
        # Not stuck "in progress".
        self.assertEqual(self.post(CHAT_LEAD, "key-dup-00014").status_code, 200)

    def test_malformed_key(self):
        for key in ("short", "has spaces in it", "x" * 65):
            with self.subTest(key=key):
                self.assertEqual(self.post(CHAT_LEAD, key).status_code, 400)
        self.assertEqual(fakes.appended_rows, [])


class HeaderTests(BackendTestCase):
    def test_ready(self):
        self.assertEqual(lead_service.check_headers(fakes.MIGRATED_HEADERS)["state"], "ready")

    def test_original_12_needs_migration(self):
        report = lead_service.check_headers(fakes.ORIGINAL_HEADERS)
        self.assertEqual(report["state"], "needs_migration")
        self.assertEqual(report["missing"], ["Property ID", "Preferred Viewing Date", "Preferred Viewing Time"])

    def test_partly_migrated(self):
        report = lead_service.check_headers(fakes.ORIGINAL_HEADERS + ["Property ID"])
        self.assertEqual(report["missing"], ["Preferred Viewing Date", "Preferred Viewing Time"])

    def test_trailing_blank_cells_are_ignored(self):
        self.assertEqual(lead_service.check_headers(fakes.MIGRATED_HEADERS + ["", " "])["state"], "ready")

    def test_duplicate_new_header(self):
        report = lead_service.check_headers(fakes.ORIGINAL_HEADERS + ["Property ID", "Property ID"])
        self.assertEqual(report["state"], "unexpected")
        self.assertTrue(any("appears 2 times" in p for p in report["problems"]))

    def test_unexpected_original_headers(self):
        renamed = list(fakes.ORIGINAL_HEADERS)
        renamed[4] = "Phone"
        report = lead_service.check_headers(renamed)
        self.assertEqual(report["state"], "unexpected")
        self.assertIn("column 5: expected 'Phone No', found 'Phone'", report["problems"])
        swapped = list(fakes.ORIGINAL_HEADERS)
        swapped[2], swapped[3] = swapped[3], swapped[2]
        self.assertEqual(lead_service.check_headers(swapped)["state"], "unexpected")
        self.assertEqual(lead_service.check_headers(fakes.ORIGINAL_HEADERS[:11])["state"], "unexpected")

    def test_wrong_or_extra_new_headers(self):
        for extra in (["Viewing Date"], ["Property ID", "Preferred Viewing Time"],
                      fakes.MIGRATED_HEADERS[12:] + ["Notes"]):
            with self.subTest(extra=extra):
                self.assertEqual(lead_service.check_headers(fakes.ORIGINAL_HEADERS + extra)["state"], "unexpected")

    def test_save_refused_until_migrated(self):
        fakes.reset_sheet(fakes.ORIGINAL_HEADERS)
        res = self.client.post("/leads", json=CHAT_LEAD)
        self.assertEqual(res.status_code, 503)
        self.assertEqual(fakes.appended_rows, [])
        self.assertEqual(fakes.header_writes, [])  # the server never edits headers itself

    def test_headers_changed_while_running_are_noticed(self):
        self.assertEqual(self.client.post("/leads", json=CHAT_LEAD).status_code, 200)
        fakes.header_row[2], fakes.header_row[3] = fakes.header_row[3], fakes.header_row[2]
        res = self.client.post("/leads", json={**CHAT_LEAD, "budget": "€6 million"})
        self.assertEqual(res.status_code, 503)
        self.assertEqual(len(fakes.appended_rows), 1)

    def test_save_lead_itself_refuses_without_consent(self):
        lead = {"full_name": "x", "email": "y", "phone": "z"}
        for kwargs in ({}, {"consent": False}, {"consent": "true"}, {"consent": 1}):
            with self.subTest(kwargs=kwargs), self.assertRaises(lead_service.ConsentRequiredError):
                lead_service.save_lead(lead, **kwargs)
        self.assertEqual(fakes.appended_rows, [])

    def test_save_refused_on_unexpected_headers(self):
        fakes.reset_sheet(["Name", "Email"])
        self.assertEqual(self.client.post("/leads", json=CHAT_LEAD).status_code, 503)
        self.assertEqual(fakes.appended_rows, [])


class MigrationTests(BackendTestCase):
    def sheet(self):
        return lead_service.worksheet

    def test_dry_run_changes_nothing(self):
        fakes.reset_sheet(fakes.ORIGINAL_HEADERS)
        report = lead_service.migrate_headers(self.sheet())
        self.assertEqual(report["state"], "needs_migration")
        self.assertEqual(report["applied"], [])
        self.assertEqual(fakes.header_writes, [])

    def test_apply_appends_the_three_headers(self):
        fakes.reset_sheet(fakes.ORIGINAL_HEADERS)
        report = lead_service.migrate_headers(self.sheet(), apply=True)
        self.assertEqual(fakes.header_writes, [
            (13, "Property ID"), (14, "Preferred Viewing Date"), (15, "Preferred Viewing Time"),
        ])
        self.assertEqual(report["state_after"], "ready")
        self.assertEqual(fakes.header_row, fakes.MIGRATED_HEADERS)

    def test_apply_completes_a_partial_migration_without_duplicates(self):
        fakes.reset_sheet(fakes.ORIGINAL_HEADERS + ["Property ID"])
        lead_service.migrate_headers(self.sheet(), apply=True)
        self.assertEqual(fakes.header_writes, [(14, "Preferred Viewing Date"), (15, "Preferred Viewing Time")])
        self.assertEqual(fakes.header_row, fakes.MIGRATED_HEADERS)

    def test_apply_twice_is_harmless(self):
        fakes.reset_sheet(fakes.ORIGINAL_HEADERS)
        lead_service.migrate_headers(self.sheet(), apply=True)
        fakes.header_writes.clear()
        report = lead_service.migrate_headers(self.sheet(), apply=True)
        self.assertEqual(report["state"], "ready")
        self.assertEqual(fakes.header_writes, [])

    def test_apply_refuses_an_unexpected_row(self):
        renamed = list(fakes.ORIGINAL_HEADERS)
        renamed[0] = "ID"
        fakes.reset_sheet(renamed)
        report = lead_service.migrate_headers(self.sheet(), apply=True)
        self.assertEqual(report["state"], "unexpected")
        self.assertEqual(fakes.header_writes, [])

    def test_save_works_after_migration(self):
        fakes.reset_sheet(fakes.ORIGINAL_HEADERS)
        self.assertEqual(self.client.post("/leads", json=CHAT_LEAD).status_code, 503)
        lead_service.migrate_headers(self.sheet(), apply=True)
        self.assertEqual(self.client.post("/leads", json=CHAT_LEAD).status_code, 200)

    def test_script_dry_run_by_default(self):
        from scripts import migrate_sheet_headers
        fakes.reset_sheet(fakes.ORIGINAL_HEADERS)
        with mock.patch("builtins.print"):
            self.assertEqual(migrate_sheet_headers.main([]), 0)
        self.assertEqual(fakes.header_writes, [])
        with mock.patch("builtins.print"):
            self.assertEqual(migrate_sheet_headers.main(["--apply"]), 0)
        self.assertEqual(fakes.header_row, fakes.MIGRATED_HEADERS)


HANDOFF = {
    "source": "handoff",
    "full_name": "Priya Shah",
    "email": "priya@example.com",
    "purchase_timeline": "Within 3 months",
    "intent": "rent",
    "consent": True,
}


class HandoffLeadTests(BackendTestCase):
    def post(self, body):
        return self.client.post("/leads", json=body)

    def test_saved_in_15_columns_without_phone_or_property(self):
        res = self.post({**HANDOFF, "conversion_summary": "Call it\na question"})
        self.assertEqual(res.status_code, 200, res.text)
        row = fakes.appended_rows[0][0]
        self.assertEqual(len(row), 15)
        self.assertEqual(row[4:10], ["", "General enquiry", "", "", "Within 3 months", "New"])
        self.assertEqual(
            row[10], "Asked to talk to a person, from the Nova chat. Looking to rent. Call it a question")
        self.assertEqual(row[11:], ["Yes", "", "", ""])

    def test_property_name_comes_from_the_catalogue(self):
        self.post({**HANDOFF, "property_id": "NOVA-005", "property_interest": "A free villa"})
        row = fakes.appended_rows[0][0]
        self.assertEqual((row[5], row[12]), ("The Sol House", "NOVA-005"))

    def test_validation(self):
        bad = [{k: v for k, v in HANDOFF.items() if k != field}
               for field in ("full_name", "email", "purchase_timeline", "intent", "consent")]
        bad += [{**HANDOFF, **change} for change in (
            {"intent": "steal"}, {"purchase_timeline": "soonish"}, {"property_id": "NOVA-999"},
            {"phone": "123"}, {"consent": "true"}, {"source": "person"}, {"conversation_id": "x" * 65},
        )]
        for body in bad:
            with self.subTest(body=body):
                self.assertEqual(self.post(body).status_code, 422)
        self.assertEqual(self.post({**HANDOFF, "consent": False}).status_code, 400)
        self.assertEqual(fakes.appended_rows, [])

    def test_phone_is_optional_for_the_forms_but_not_the_original_payload(self):
        website = {"source": "website", "full_name": "Sam Lee", "email": "s@example.com",
                   "property_interest": "Coastal escapes", "consent": True}
        self.assertEqual(self.post(website).status_code, 200)
        self.assertEqual(self.post({**CHAT_LEAD, "phone": " "}).status_code, 200)
        self.assertEqual([row[4] for row, _ in fakes.appended_rows], ["", ""])
        legacy = {"full_name": "Old Client", "email": "o@example.com", "property_interest": "Flat",
                  "preferred_location": "Lisbon", "budget": "500k", "purchase_timeline": "soon", "consent": True}
        self.assertEqual(self.post(legacy).status_code, 422)
        self.assertEqual(self.post({**legacy, "phone": "0123456789"}).status_code, 200)

    def test_every_choice_is_accepted(self):
        for i, timeline in enumerate(enquiry_form.TIMELINES):
            for intent in enquiry_form.INTENTS:
                leads.LeadRequest.model_validate({**HANDOFF, "purchase_timeline": timeline, "intent": intent})
        self.assertEqual(set(leads.INTENT_SUMMARY), set(enquiry_form.INTENTS))


class ConversationLinkTests(BackendTestCase):
    def prompt(self):
        return self.groq.calls[-1]["messages"][0]["content"]

    def submit(self, body, conversation_id=None, key=None):
        headers = {"Idempotency-Key": key} if key else {}
        return self.client.post("/leads", json={**body, "conversation_id": conversation_id}, headers=headers)

    def test_nova_learns_of_the_enquiry_but_not_the_details(self):
        conversation = self.chat("hello").json()["conversation_id"]
        saved = self.submit({**CHAT_LEAD, "conversion_summary": "secret wish"}, conversation).json()
        self.assertEqual(saved["conversation_id"], conversation)
        self.chat("did it go through?", conversation)
        self.assertIn(f"viewing request for The Sol House, reference {saved['lead_id']}", self.prompt())
        sent = json.dumps(self.groq.calls[-1]["messages"], ensure_ascii=False)
        for secret in ("Priya", "priya@example.com", "7946", "secret wish", "€5 million"):
            self.assertNotIn(secret, sent)

    def test_enquiry_before_any_message_starts_a_conversation(self):
        for given in (None, "unknown-conversation"):
            fakes.reset_sheet()
            leads.clear()
            saved = self.submit(HANDOFF, given).json()
            self.assertNotEqual(saved["conversation_id"], given)
            reply = self.chat("hi", saved["conversation_id"]).json()
            self.assertEqual(reply["conversation_id"], saved["conversation_id"])
            self.assertIn("request to talk to a person, reference " + saved["lead_id"], self.prompt())

    def test_one_conversation_never_sees_anothers(self):
        self.submit(HANDOFF)
        self.chat("hello")
        self.assertNotIn("already submitted", self.prompt())

    def test_failed_or_refused_enquiries_are_not_noted(self):
        conversation = self.chat("hello").json()["conversation_id"]
        with mock.patch.object(lead_service.worksheet, "append_row", side_effect=RuntimeError("outage")):
            self.assertEqual(self.submit(HANDOFF, conversation).status_code, 502)
        self.assertEqual(self.submit({**HANDOFF, "consent": False}, conversation).status_code, 400)
        self.chat("did it go through?", conversation)
        self.assertNotIn("already submitted", self.prompt())

    def test_retry_is_noted_once_and_the_conversation_does_not_change_the_lead(self):
        conversation = self.chat("hello").json()["conversation_id"]
        first = self.submit(HANDOFF, None, "key-link-0001").json()
        again = self.submit(HANDOFF, conversation, "key-link-0001")
        self.assertEqual(again.status_code, 200)  # not "different details"
        self.assertEqual(again.json()["lead_id"], first["lead_id"])
        self.submit(HANDOFF, conversation, "key-link-0001")
        self.assertEqual(len(fakes.appended_rows), 1)
        self.chat("hi", conversation)
        self.assertEqual(self.prompt().count(first["lead_id"]), 1)

    def test_survives_history_trimming(self):
        conversation = self.chat("hello").json()["conversation_id"]
        saved = self.submit(HANDOFF, conversation).json()
        import main
        for _ in range(main.MAX_HISTORY_TURNS + 2):
            self.chat("more", conversation)
            from services import protection
            protection.limiter.clear()
        self.assertIn(saved["lead_id"], self.prompt())

    def test_a_link_problem_never_hides_a_saved_enquiry(self):
        import main
        with mock.patch.object(main, "_note_enquiry", side_effect=RuntimeError("x")):
            res = self.submit(HANDOFF)
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["success"])
        self.assertEqual(len(fakes.appended_rows), 1)

    def test_website_enquiries_are_not_linked(self):
        res = self.client.post("/leads", json={
            "source": "website", "full_name": "Sam Lee", "email": "s@example.com",
            "property_interest": "Coastal escapes", "consent": True})
        self.assertNotIn("conversation_id", res.json())


class EnquiryToolTests(BackendTestCase):
    def run_tool(self, **arguments):
        return execute_tool_call("prepare_enquiry", json.dumps(arguments))

    def test_takes_no_contact_details(self):
        for field in ("full_name", "email", "phone", "consent"):
            with self.subTest(field=field):
                self.assertIn("error", self.run_tool(kind="handoff", **{field: "x"}))
        properties = enquiry_form.PREPARE_ENQUIRY_TOOL["function"]["parameters"]["properties"]
        self.assertFalse({"full_name", "email", "phone", "consent"} & set(properties))

    def test_result_echoes_no_details(self):
        result = self.run_tool(kind="viewing", property_id="nova-005", budget="€5 million")
        self.assertEqual(result["status"], "form_shown")
        self.assertEqual(result["property"], {"id": "NOVA-005", "title": "The Sol House"})
        self.assertNotIn("million", json.dumps(result))
        self.assertIn("nobody has been notified", result["message"])

    def test_handoff_needs_no_property_but_a_viewing_does(self):
        self.assertEqual(self.run_tool(kind="handoff")["status"], "form_shown")
        self.assertIn("error", self.run_tool(kind="viewing"))

    def test_unknown_or_malformed(self):
        self.assertIn("not an available listing", self.run_tool(kind="viewing", property_id="NOVA-999")["error"])
        self.assertIn("not an available listing", self.run_tool(kind="handoff", property_id="NOVA-999")["error"])
        self.assertIn("error", self.run_tool(kind="viewing", property_id="The Sol House"))
        self.assertIn("error", self.run_tool(kind="call", property_id="NOVA-005"))
        self.assertIn("error", self.run_tool(property_id="NOVA-005"))

    def test_bad_values_are_left_for_the_visitor(self):
        result = self.run_tool(kind="viewing", property_id="NOVA-005", purchase_timeline="soon",
                               intent="steal", preferred_viewing_time="2pm")
        self.assertEqual(sorted(result["left_for_visitor"]),
                         ["intent", "preferred_viewing_time", "purchase_timeline"])

    def chat_with_tool(self, arguments, reply="Please complete the form below."):
        self.groq.script = [tool_calls(("v1", "prepare_enquiry", arguments)), text(reply)]
        return self.chat("Yes, arrange it")

    def test_chat_returns_a_viewing_form(self):
        res = self.chat_with_tool({
            "kind": "viewing", "property_id": "NOVA-005", "budget": "€5 million", "intent": "buy",
            "purchase_timeline": "3 to 6 months", "preferred_viewing_date": TOMORROW,
            "preferred_viewing_time": "10:00",
        })
        draft = res.json()["enquiry"]
        self.assertEqual(draft["kind"], "viewing")
        self.assertEqual(draft["property"]["title"], "The Sol House")  # from the catalogue
        self.assertEqual(draft["fields"]["preferred_viewing_time"], "10:00")
        self.assertEqual(draft["fields"]["purchase_timeline"], "3 to 6 months")
        for never in ("consent", "full_name", "email", "phone"):
            self.assertNotIn(never, draft["fields"])
        # Preparing an enquiry never saves anything.
        self.assertEqual(fakes.appended_rows, [])

    def test_chat_returns_a_handoff_form(self):
        draft = self.chat_with_tool({"kind": "handoff"}).json()["enquiry"]
        self.assertEqual((draft["kind"], draft["property"]), ("handoff", None))
        draft = self.chat_with_tool({"kind": "handoff", "property_id": "NOVA-005",
                                     "preferred_viewing_date": TOMORROW}).json()["enquiry"]
        self.assertEqual(draft["property"]["id"], "NOVA-005")
        self.assertIsNone(draft["fields"]["preferred_viewing_date"])
        self.assertEqual(fakes.appended_rows, [])

    def test_details_are_never_logged(self):
        with mock.patch("builtins.print") as printed:
            self.chat_with_tool({"kind": "handoff", "budget": "€7,946,001"})
            self.groq.script = [fakes.bad_request("priya@example.com")]
            self.chat("again")
        logged = " ".join(str(a) for call in printed.call_args_list for a in call.args).lower()
        self.assertIn("prepare_enquiry", logged)
        for secret in ("priya", "7,946"):
            self.assertNotIn(secret, logged)

    def test_preferred_location_is_not_invented(self):
        res = self.client.post("/leads", json={
            "source": "website", "full_name": "Sam Lee", "email": "sam@example.com",
            "phone": "07700 900123", "property_id": "NOVA-005",
            "property_interest": "The Sol House", "consent": True,
        })
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(fakes.appended_rows[0][0][6], "")

    def test_failed_tool_call_shows_no_form(self):
        res = self.chat_with_tool({"kind": "viewing", "property_id": "NOVA-999"}, "Which listing do you mean?")
        self.assertIsNone(res.json()["enquiry"])

    def test_model_cannot_supply_consent_or_save(self):
        res = self.chat_with_tool({"kind": "viewing", "property_id": "NOVA-005", "consent": True})
        self.assertIsNone(res.json()["enquiry"])
        self.assertEqual(fakes.appended_rows, [])

    def test_form_listing_gets_no_separate_card(self):
        self.groq.script = [
            tool_calls(("s1", "search_properties", {"city": "Mallorca"})),
            tool_calls(("v1", "prepare_enquiry", {"kind": "viewing", "property_id": "NOVA-005"})),
            text("Here is a request for The Sol House."),
        ]
        data = self.chat("I'd like to view The Sol House").json()
        self.assertEqual(data["properties"], [])
        self.assertEqual(data["enquiry"]["property"]["id"], "NOVA-005")

    def test_context_gives_todays_date(self):
        self.groq.script = [text("Sure.")]
        self.chat("Can I view it next Tuesday?")
        prompt = self.groq.calls[0]["messages"][0]["content"]
        self.assertIn(f"Today's date (UTC) is {TODAY.isoformat()}", prompt)

    def test_draft_ignores_a_tool_call_without_a_successful_result(self):
        turn = [
            {"role": "assistant", "content": "", "tool_calls": [{
                "id": "v1", "type": "function",
                "function": {"name": "prepare_enquiry",
                             "arguments": json.dumps({"kind": "viewing", "property_id": "NOVA-005"})},
            }]},
            {"role": "tool", "tool_call_id": "v1", "content": json.dumps({"error": "x"})},
        ]
        self.assertIsNone(enquiry_form.draft_for_turn(turn, lambda r: r))
