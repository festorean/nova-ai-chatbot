"""Stage 3D, Phase 2: priority rules, the Lead Events tab, first statuses and
the sheet setup plan. Google Sheets is faked throughout."""

import copy
import json
import re
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from tests import fakes
from tests.base import BackendTestCase
from tests.test_leads import CHAT_LEAD, HANDOFF, TODAY

from scripts import setup_lead_events as setup
from services import enquiry_form, lead_events, lead_service, leads

WEBSITE = {
    "source": "website", "full_name": "Sam Lee", "email": "sam@example.com",
    "property_interest": "Coastal escapes", "consent": True,
}
LATER = {"preferred_viewing_date": (TODAY + timedelta(days=60)).isoformat()}


class PriorityTests(BackendTestCase):
    def rate(self, body, **changes):
        return lead_events.rate(leads.LeadRequest.model_validate({**body, **changes}), TODAY)[0]

    def test_viewing(self):
        self.assertEqual(self.rate(CHAT_LEAD, **LATER, purchase_timeline="Within 3 months"), "High")
        for timeline in enquiry_form.TIMELINES[1:]:
            self.assertEqual(self.rate(CHAT_LEAD, **LATER, purchase_timeline=timeline), "Medium")

    def test_viewing_date_boundary(self):
        for days, expected in ((0, "High"), (14, "High"), (15, "Medium")):
            date = (TODAY + timedelta(days=days)).isoformat()
            self.assertEqual(self.rate(CHAT_LEAD, preferred_viewing_date=date), expected, days)

    def test_person(self):
        self.assertEqual(self.rate(HANDOFF), "High")
        self.assertEqual(self.rate(HANDOFF, purchase_timeline="Just exploring"), "Medium")

    def test_website(self):
        for timeline, with_listing, without in (
            ("Within 3 months", "Medium", "Not rated"), ("3 to 6 months", "Medium", "Not rated"),
            ("6 to 12 months", "Low", "Low"), ("More than a year", "Low", "Low"),
            ("Just exploring", "Low", "Low"), ("Not sure yet", "Not rated", "Not rated"),
            (None, "Not rated", "Not rated"),
        ):
            with self.subTest(timeline=timeline):
                self.assertEqual(self.rate(WEBSITE, purchase_timeline=timeline, property_id="NOVA-005"), with_listing)
                self.assertEqual(self.rate(WEBSITE, purchase_timeline=timeline), without)

    def test_money_and_words_play_no_part(self):
        base = self.rate(WEBSITE)
        self.assertEqual(self.rate(WEBSITE, budget="€50 million", conversion_summary="URGENT! Buying today!"), base)
        self.assertEqual(self.rate(CHAT_LEAD, **LATER, budget="nothing"), self.rate(CHAT_LEAD, **LATER, budget="€9bn"))

    def test_every_rating_says_why(self):
        for body in (CHAT_LEAD, HANDOFF, WEBSITE, {**WEBSITE, "purchase_timeline": "Just exploring"}):
            self.assertTrue(lead_events.rate(leads.LeadRequest.model_validate(body), TODAY)[1])


class EventTests(BackendTestCase):
    def setUp(self):
        super().setUp()
        fakes.set_up_events()

    def post(self, body, key=None):
        return self.client.post("/leads", json=body, headers={"Idempotency-Key": key} if key else {})

    def rows(self):
        return fakes.events["rows"][1:]

    def test_saved_enquiry_adds_three_events_without_details(self):
        res = self.post({**CHAT_LEAD, "consent_version": "2026-12-01"})
        lead_id = res.json()["lead_id"]
        self.assertEqual([r[3] for r in self.rows()], list(lead_events.APP_EVENTS))
        for row in self.rows():
            self.assertEqual(len(row), 6)
            self.assertEqual((row[1], row[4]), (lead_id, lead_events.ACTOR))
        self.assertEqual([r[5] for r in self.rows()], [
            "Viewing request from the chat; NOVA-005", "Wording 2026-12-01",
            "High: asked for a viewing; viewing date within 14 days"])
        written = json.dumps(self.rows(), ensure_ascii=False)
        for secret in ("Priya", "example.com", "7946", "million", "Mallorca"):
            self.assertNotIn(secret, written)

    def test_nothing_internal_is_returned_to_the_visitor(self):
        res = self.post(CHAT_LEAD)
        self.assertNotIn("High", res.text)
        self.assertNotIn("riority", res.text)
        self.assertEqual(set(res.json()), {"success", "lead_id", "message", "conversation_id"})

    def test_first_status(self):
        self.post(CHAT_LEAD), self.post(HANDOFF), self.post(WEBSITE)
        self.assertEqual([row[9] for row, _ in fakes.appended_rows], ["Viewing requested", "New", "New"])

    def test_client_cannot_set_status_or_priority(self):
        self.post({**WEBSITE, "lead_status": "Converted", "priority": "High"})
        self.assertEqual(fakes.appended_rows[0][0][9], "New")
        self.assertEqual(self.rows()[2][5], "Not rated: not enough information")

    def test_consent_version(self):
        self.assertEqual(self.post({**WEBSITE, "consent_version": "1999-01-01"}).status_code, 422)
        self.assertEqual(fakes.appended_rows, [])
        self.post(WEBSITE)
        self.assertEqual(self.rows()[1][5], "Wording version not stated")

    def test_site_and_backend_agree_on_the_consent_version(self):
        path = Path(__file__).resolve().parents[2] / "frontend" / "frontend" / "src" / "lib" / "leads.ts"
        version = re.search(r'CONSENT_VERSION = "([^"]+)"', path.read_text(encoding="utf-8")).group(1)
        self.assertIn(version, leads.CONSENT_VERSIONS)

    def test_repeat_adds_no_events(self):
        self.post(CHAT_LEAD, "key-event-0001")
        self.post(CHAT_LEAD, "key-event-0001")
        leads.clear()  # a restart
        self.post(CHAT_LEAD, "key-event-0001")
        self.assertEqual(len(self.rows()), 3)
        self.assertEqual(len(fakes.appended_rows), 1)

    def test_failed_save_adds_no_events(self):
        with mock.patch.object(lead_service.worksheet, "append_row", side_effect=RuntimeError("x")):
            self.assertEqual(self.post(CHAT_LEAD).status_code, 502)
        self.assertEqual(self.post({**CHAT_LEAD, "consent": False}).status_code, 400)
        self.assertEqual(self.rows(), [])

    def test_event_problem_never_affects_the_enquiry_and_is_retried(self):
        fakes.events["fail"] = TimeoutError("priya@example.com")
        with mock.patch("builtins.print") as printed:
            res = self.post(CHAT_LEAD)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(fakes.appended_rows), 1)
        logged = " ".join(str(a) for c in printed.call_args_list for a in c.args)
        self.assertNotIn("priya", logged.lower())
        fakes.events["fail"] = None
        self.post(HANDOFF)
        self.assertEqual(len(self.rows()), 6)
        self.assertEqual(len({r[0] for r in self.rows()}), 6)

    def test_written_but_reply_lost_is_not_written_twice(self):
        real = fakes.FakeEventsTab.append_rows

        def lost(tab, rows, **kwargs):
            real(tab, rows, **kwargs)
            raise TimeoutError()

        with mock.patch.object(fakes.FakeEventsTab, "append_rows", lost):
            self.post(CHAT_LEAD)
        self.post(HANDOFF)
        self.assertEqual(len(self.rows()), 6)

    def test_missing_or_changed_tab_never_stops_enquiries(self):
        for rows in (None, [["Something else"]], [fakes.EVENT_HEADERS[::-1]], [[]]):
            fakes.reset_sheet()
            leads.clear()
            lead_events.clear()
            fakes.events["rows"] = copy.deepcopy(rows)
            self.assertEqual(self.post(CHAT_LEAD).status_code, 200)
            self.assertEqual(len(fakes.appended_rows), 1)
            self.assertEqual(fakes.events["rows"], rows)  # left untouched
        fakes.set_up_events()  # set up later, without a restart
        self.post(HANDOFF)
        self.assertEqual(len(self.rows()), 6)

    def test_staff_rows_are_kept(self):
        mine = ["", "NOVA-1", "today", "Note", "Staff", "Rang"]
        fakes.events["rows"].append(mine)
        self.post(CHAT_LEAD)
        self.assertEqual(self.rows()[0], mine)
        self.assertEqual(len(self.rows()), 4)

    def test_waiting_events_are_bounded(self):
        fakes.events["fail"] = TimeoutError()
        with mock.patch("builtins.print"):
            lead_events.record([[f"E{i}", "L", "t", "Note", "a", "d"] for i in range(lead_events.MAX_PENDING + 20)])
        self.assertEqual(len(lead_events._pending), lead_events.MAX_PENDING)


class SetupPlanTests(BackendTestCase):
    LEAD_ID = 0

    def metadata(self, rows=12, events=False, done=False):
        lead = {"properties": {"sheetId": 0, "title": "Leads", "index": 0, "gridProperties": {"rowCount": rows}}}
        sheets = [lead]
        validation = [{"rowData": [{"values": [{"dataValidation": {}}]}]}]
        if events:
            sheets.append({"properties": {"sheetId": 9, "title": setup.TAB, "index": 1, "gridProperties": {"rowCount": 1000}}})
        if done:
            lead["data"] = validation
            lead["protectedRanges"] = [{"description": setup.MARK + n} for n in (
                "lead header row", "Lead ID column", "Date Created column", "Consent column", "Property ID column")]
            sheets[1]["data"] = validation
            sheets[1]["protectedRanges"] = [{"description": setup.MARK + "Lead Events header row"}]
        return {"sheets": sheets}

    def plan(self, metadata, header=fakes.MIGRATED_HEADERS, events_header=None):
        return setup.plan(self.LEAD_ID, header, events_header, metadata)

    def test_first_run(self):
        report = self.plan(self.metadata())
        kinds = [next(iter(r)) for r in report["requests"]]
        self.assertEqual(kinds, ["addSheet", "updateCells", "appendDimension"]
                         + ["setDataValidation"] * 2 + ["addProtectedRange"] * 6)
        self.assertEqual(len(report["changes"]), 10)

    def test_never_writes_to_or_deletes_lead_cells(self):
        for request in self.plan(self.metadata())["requests"]:
            [(kind, body)] = request.items()
            self.assertFalse(kind.startswith("delete"))
            if kind == "updateCells":
                self.assertEqual(body["start"]["sheetId"], setup.NEW_TAB_ID)
            if kind == "addProtectedRange":
                self.assertTrue(body["protectedRange"]["warningOnly"])  # never locks anyone out
            if kind == "setDataValidation":
                self.assertFalse(body["rule"]["strict"])

    def test_dropdown_columns_and_new_tab_last(self):
        requests = self.plan(self.metadata())["requests"]
        dropdowns = [r["setDataValidation"]["range"] for r in requests if "setDataValidation" in r]
        self.assertEqual([(d["sheetId"], d["startColumnIndex"]) for d in dropdowns], [(0, 9), (setup.NEW_TAB_ID, 3)])
        self.assertEqual(requests[0]["addSheet"]["properties"]["index"], 1)

    def test_statuses_include_what_the_app_writes(self):
        for body in (CHAT_LEAD, HANDOFF, WEBSITE):
            self.assertIn(leads.lead_record(leads.LeadRequest.model_validate(body))["lead_status"], setup.STATUSES)

    def test_second_run_changes_nothing(self):
        report = self.plan(self.metadata(rows=500, events=True, done=True), events_header=fakes.EVENT_HEADERS)
        self.assertEqual(report, {"problems": [], "changes": [], "requests": []})

    def test_anything_unexpected_stops_everything(self):
        cases = [
            self.plan(self.metadata(), header=fakes.ORIGINAL_HEADERS),
            self.plan(self.metadata(events=True), events_header=["Other"]),
            self.plan(self.metadata(events=True), events_header=[]),
        ]
        for report in cases:
            self.assertTrue(report["problems"])
            self.assertEqual(report["requests"], [])

    def run_main(self, argv, metadata):
        calls = []
        fake = SimpleNamespace(
            fetch_sheet_metadata=lambda params=None: copy.deepcopy(metadata),
            batch_update=calls.append,
            worksheet=lambda title: SimpleNamespace(row_values=lambda n: fakes.EVENT_HEADERS),
        )
        sheet = SimpleNamespace(id=0, title="Leads", row_values=lambda n: fakes.MIGRATED_HEADERS)
        with mock.patch.object(setup, "spreadsheet", fake), mock.patch.object(setup, "worksheet", sheet), \
                mock.patch("builtins.print"):
            code = setup.main(argv)
        return code, calls

    def test_dry_run_by_default(self):
        self.assertEqual(self.run_main([], self.metadata()), (0, []))
        code, calls = self.run_main(["--apply"], self.metadata())
        self.assertEqual((code, len(calls)), (0, 1))  # one all-or-nothing request
        done = self.metadata(rows=500, events=True, done=True)
        self.assertEqual(self.run_main(["--apply"], done), (0, []))
