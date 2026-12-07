import os
import tempfile
from pathlib import Path

from tests.base import TEST_TOKEN, BackendTestCase
from tests import fakes
from tests.test_leads import CHAT_LEAD

import main
from fastapi.testclient import TestClient
from scripts import create_api_token
from services import protection

VISITOR_A, VISITOR_B = "a" * 32, "b" * 32


class TokenTests(BackendTestCase):
    def anyone(self, headers=None):
        return TestClient(main.app, headers=headers or {})

    def assert_untouched(self):
        self.assertEqual(self.groq.calls, [])
        self.assertEqual(fakes.appended_rows, [])

    def test_refused_without_or_with_wrong_token(self):
        for headers in (
            {}, {"Authorization": "Bearer"}, {"Authorization": "Bearer wrong"},
            {"Authorization": TEST_TOKEN}, {"Authorization": f"Basic {TEST_TOKEN}"},
            {"Authorization": f"Bearer {TEST_TOKEN}x"},
            {"Authorization": b"Bearer \xe9"},
        ):
            with self.subTest(headers=headers):
                client = self.anyone(headers)
                self.assertEqual(client.post("/chat", json={"message": "hi"}).status_code, 401)
                self.assertEqual(client.post("/leads", json=CHAT_LEAD).status_code, 401)
                # Refused before the body is even parsed.
                self.assertEqual(client.post("/leads", content=b"{bad").status_code, 401)
        self.assert_untouched()

    def test_fails_closed_when_unconfigured_or_weak(self):
        for value in ("", "   ", "short"):
            os.environ["NOVA_API_TOKEN"] = value
            for headers in ({}, {"Authorization": f"Bearer {value}"}):
                client = self.anyone(headers)
                self.assertEqual(client.post("/leads", json=CHAT_LEAD).status_code, 503)
                self.assertEqual(client.post("/chat", json={"message": "hi"}).status_code, 503)
        self.assert_untouched()

    def test_correct_token_works_and_health_is_open(self):
        self.assertEqual(self.client.post("/leads", json=CHAT_LEAD).status_code, 200)
        self.assertEqual(self.chat("hi").status_code, 200)
        self.assertEqual(self.anyone().get("/health").status_code, 200)

    def test_no_api_pages(self):
        for path in ("/docs", "/redoc", "/openapi.json"):
            self.assertEqual(self.anyone().get(path).status_code, 401)
            self.assertEqual(self.client.get(path).status_code, 404)

    def test_test_pages_need_the_switch_and_this_computer(self):
        import importlib
        import os
        from unittest import mock
        with mock.patch.dict(os.environ, {"NOVA_DOCS": "1"}):
            module = importlib.reload(main)
        try:
            module.client = self.groq
            local = TestClient(module.app, client=("127.0.0.1", 5000))
            self.assertEqual(local.get("/docs").status_code, 200)
            schema = local.get("/openapi.json").json()
            self.assertIn("HTTPBearer", schema["components"]["securitySchemes"])
            # The pages open, but every call still needs the token.
            self.assertEqual(local.post("/leads", json=CHAT_LEAD).status_code, 401)
            self.assertEqual(local.post("/chat", json={"message": "hi"}).status_code, 401)
            elsewhere = TestClient(module.app, client=("203.0.113.9", 5000))
            proxied = TestClient(module.app, client=("127.0.0.1", 5000), headers={"X-Forwarded-For": "203.0.113.9"})
            for client in (elsewhere, proxied):
                self.assertEqual(client.get("/docs").status_code, 404)
                self.assertEqual(client.get("/openapi.json").status_code, 404)
            authorised = TestClient(module.app, client=("127.0.0.1", 5000),
                                    headers={"Authorization": f"Bearer {TEST_TOKEN}"})
            self.assertEqual(authorised.post("/leads", json=CHAT_LEAD).status_code, 200)
        finally:
            with mock.patch.dict(os.environ, {"NOVA_DOCS": ""}):
                importlib.reload(main)

    def test_token_is_never_in_a_reply(self):
        for res in (self.anyone().post("/chat", json={}), self.client.get("/health"), self.chat("hi")):
            self.assertNotIn(TEST_TOKEN, res.text + str(res.headers))


class RateLimitTests(BackendTestCase):
    def say(self, visitor=None):
        headers = {"X-Nova-Visitor": visitor} if visitor else {}
        return self.client.post("/chat", json={"message": "hi"}, headers=headers)

    def test_chat_limit_is_per_visitor_and_stops_before_groq(self):
        for _ in range(10):
            self.assertEqual(self.say(VISITOR_A).status_code, 200)
        calls = len(self.groq.calls)
        res = self.say(VISITOR_A)
        self.assertEqual(res.status_code, 429)
        self.assertGreaterEqual(int(res.headers["Retry-After"]), 1)
        self.assertEqual(len(self.groq.calls), calls)
        self.assertEqual(self.say(VISITOR_B).status_code, 200)

    def test_limit_for_everyone_holds_when_visitors_change(self):
        for i in range(30):
            self.assertEqual(self.say(f"{i:032x}").status_code, 200)
        self.assertEqual(self.say("f" * 32).status_code, 429)
        self.assertEqual(self.say().status_code, 429)
        self.assertEqual(self.say("not-a-hash").status_code, 429)

    def test_leads_limit_saves_nothing_and_leaves_no_stuck_key(self):
        headers = {"X-Nova-Visitor": VISITOR_A}
        for i in range(10):
            body = {**CHAT_LEAD, "email": f"p{i}@example.com"}
            self.assertEqual(self.client.post("/leads", json=body, headers=headers).status_code, 200)
        body = {**CHAT_LEAD, "email": "late@example.com"}
        keyed = {**headers, "Idempotency-Key": "late-key-0001"}
        self.assertEqual(self.client.post("/leads", json=body, headers=keyed).status_code, 429)
        self.assertEqual(len(fakes.appended_rows), 10)
        # The same key works once the wait is over.
        protection.limiter.clear()
        self.assertEqual(self.client.post("/leads", json=body, headers=keyed).status_code, 200)
        self.assertEqual(len(fakes.appended_rows), 11)

    def test_chat_does_not_use_up_enquiries(self):
        for _ in range(11):
            self.say(VISITOR_A)
        res = self.client.post("/leads", json=CHAT_LEAD, headers={"X-Nova-Visitor": VISITOR_A})
        self.assertEqual(res.status_code, 200)

    def test_windows_slide_and_refusals_are_not_counted(self):
        now = [0.0]
        limiter = protection.RateLimiter(
            {"x": {"visitor": [(2, 10), (3, 100)], "all": [(50, 60)]}}, clock=lambda: now[0])
        self.assertEqual([limiter.check("x", VISITOR_A) for _ in range(2)], [0, 0])
        self.assertGreater(limiter.check("x", VISITOR_A), 0)
        now[0] = 10.0
        self.assertEqual(limiter.check("x", VISITOR_A), 0)
        now[0] = 30.0
        self.assertGreater(limiter.check("x", VISITOR_A), 60)  # the long window
        now[0] = 100.0
        self.assertEqual(limiter.check("x", VISITOR_A), 0)

    def test_visitors_tracked_are_bounded(self):
        rules = {"visitor": [(1, 9)], "all": [(10**9, 9)]}
        limiter = protection.RateLimiter({"x": rules, "y": rules})
        limiter.check("y", None)  # then quiet: its count must not be forgotten
        for i in range(protection.MAX_VISITORS + 50):
            limiter.check("x", f"{i:032x}")
        self.assertLessEqual(len(limiter._hits), protection.MAX_VISITORS)
        self.assertIn("x:all", limiter._hits)
        self.assertIn("y:all", limiter._hits)


class PromptTests(BackendTestCase):
    def test_no_promise_of_contact(self):
        prompt = " ".join(main.NOVA_SYSTEM_PROMPT.split())
        self.assertNotIn("team will follow up", prompt)
        self.assertIn("Never promise that anyone will call, reply or follow up", prompt)


class TokenScriptTests(BackendTestCase):
    def test_creates_once_keeps_other_lines_and_never_prints(self):
        with tempfile.TemporaryDirectory() as folder:
            back, front = Path(folder) / ".env", Path(folder) / ".env.local"
            back.write_text("GROQ_API_KEY=x", encoding="utf-8")  # no final newline
            message = create_api_token.set_up(back, front)
            token = create_api_token.read_token(back)
            self.assertTrue(back.read_text().startswith("GROQ_API_KEY=x\n"))
            self.assertGreaterEqual(len(token), protection.MIN_TOKEN_LENGTH)
            self.assertEqual(create_api_token.read_token(front), token)
            self.assertNotIn(token, message)
            before = back.read_text(), front.read_text()
            self.assertIn("Already", create_api_token.set_up(back, front))
            self.assertEqual((back.read_text(), front.read_text()), before)

    def test_copies_an_existing_token_and_refuses_a_mismatch(self):
        with tempfile.TemporaryDirectory() as folder:
            back, front = Path(folder) / ".env", Path(folder) / ".env.local"
            back.write_text(f'NOVA_API_TOKEN="{TEST_TOKEN}"\n', encoding="utf-8")
            create_api_token.set_up(back, front)
            self.assertEqual(create_api_token.read_token(front), TEST_TOKEN)
            front.write_text("NOVA_API_TOKEN=other\n", encoding="utf-8")
            self.assertIn("different", create_api_token.set_up(back, front))
