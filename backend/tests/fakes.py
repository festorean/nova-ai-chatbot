"""
Fakes for the backend's two external services, so tests make no network calls
and can never append a row to the real Google Sheet.

Import this module before `main` or `services.lead_service`: it replaces the
`gspread` module in sys.modules.
"""

import json
import sys
from types import ModuleType, SimpleNamespace

import httpx

# ---- Google Sheets ----------------------------------------------------------

appended_rows: list = []
opened: dict = {}

ORIGINAL_HEADERS = [
    "Lead ID", "Date Created", "Full Name", "Email", "Phone No",
    "Property Interest", "Preferred Location", "Budget", "Purchase Timeline",
    "Lead Status", "Conversion Summary", "Consent",
]
MIGRATED_HEADERS = ORIGINAL_HEADERS + ["Property ID", "Preferred Viewing Date", "Preferred Viewing Time"]

# The fake sheet's first row, and every header cell a test wrote.
header_row: list = list(MIGRATED_HEADERS)
header_writes: list = []


def reset_sheet(headers=None):
    appended_rows.clear()
    header_writes.clear()
    events.update(rows=None, fail=None)
    header_row[:] = list(MIGRATED_HEADERS if headers is None else headers)


class FakeWorksheet:
    def append_row(self, row, value_input_option=None):
        appended_rows.append((row, value_input_option))

    def row_values(self, row):
        assert row == 1, "only the header row is ever read"
        values = list(header_row)
        while values and values[-1] == "":
            values.pop()
        return values

    def col_values(self, col):
        assert col == 1, "only the lead id column is ever read"
        return [header_row[0] if header_row else ""] + [row[0] for row, _ in appended_rows]

    def update_cell(self, row, col, value):
        assert row == 1, "only the header row is ever written"
        header_writes.append((col, value))
        while len(header_row) < col:
            header_row.append("")
        header_row[col - 1] = value


# ---- The Lead Events tab: None until a test sets it up ----
EVENT_HEADERS = ["Event ID", "Lead ID", "Time", "Event Type", "Actor", "Detail"]
events: dict = {"rows": None, "fail": None}


class FakeEventsTab:
    def _check(self):
        if events["fail"]:
            raise events["fail"]

    def batch_get(self, ranges):
        assert ranges == ["1:1", "A2:A"], "only the header and id column are read"
        self._check()
        return [events["rows"][:1], [row[:1] for row in events["rows"][1:]]]

    def append_rows(self, rows, value_input_option=None, table_range=None):
        self._check()
        assert (value_input_option, table_range) == ("RAW", "A1:F1")
        events["rows"].extend(list(row) for row in rows)


def set_up_events(headers=None):
    events["rows"] = [list(EVENT_HEADERS if headers is None else headers)]


def _tab(title):
    assert title == "Lead Events"
    if events["rows"] is None:
        raise LookupError("no such tab")
    return FakeEventsTab()


def _service_account(filename):
    opened["credentials"] = filename

    def open_by_key(key):
        opened["sheet_key"] = key
        return SimpleNamespace(sheet1=FakeWorksheet(), worksheet=_tab)

    def set_timeout(seconds):
        opened["timeout"] = seconds

    return SimpleNamespace(open_by_key=open_by_key, set_timeout=set_timeout)


_fake_gspread = ModuleType("gspread")
_fake_gspread.service_account = _service_account
sys.modules["gspread"] = _fake_gspread


# ---- Groq -------------------------------------------------------------------

def text(content):
    """A scripted final answer."""
    return SimpleNamespace(choices=[SimpleNamespace(
        message=SimpleNamespace(content=content, tool_calls=None))])


def tool_calls(*calls):
    """A scripted tool-call response. Each call is (id, name, arguments);
    arguments may be a dict (sent as JSON) or a raw string (sent as-is)."""
    return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(
        content=None,
        tool_calls=[
            SimpleNamespace(
                id=call_id,
                type="function",
                function=SimpleNamespace(
                    name=name,
                    arguments=args if isinstance(args, str) else json.dumps(args),
                ),
            )
            for call_id, name, args in calls
        ],
    ))])


def bad_request(code="tool_use_failed"):
    from groq import BadRequestError

    request = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    response = httpx.Response(400, request=request)
    return BadRequestError(
        f"Error code: 400 - {code}",
        response=response,
        body={"error": {"message": "Failed to call a function.", "code": code}},
    )


class FakeGroq:
    """Plays back a script of responses (or exceptions), recording each call."""

    def __init__(self):
        self.script: list = []
        self.calls: list = []
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

    def _create(self, **kwargs):
        # Copy the messages, since the caller may keep appending to its list.
        kwargs = {**kwargs, "messages": [dict(m) for m in kwargs["messages"]]}
        self.calls.append(kwargs)
        if not self.script:
            return text(f"reply {len(self.calls)}")
        item = self.script.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def rate_limited(retry_after=None):
    from groq import RateLimitError

    request = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    headers = {"retry-after": str(retry_after)} if retry_after is not None else {}
    response = httpx.Response(429, request=request, headers=headers)
    return RateLimitError(
        "Error code: 429 - rate_limit_exceeded",
        response=response,
        body={"error": {"message": "Rate limit reached", "code": "rate_limit_exceeded"}},
    )


class FakeClock:
    """Stands in for the `time` module in main: sleeping just moves the clock."""

    def __init__(self, now=1000.0):
        self.now = now
        self.slept: list = []

    def monotonic(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.now += seconds
