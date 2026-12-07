import os
import unittest
from pathlib import Path

from tests import fakes  # noqa: F401  (must come first: fakes gspread)

import main
from fastapi.testclient import TestClient
from services import lead_events, leads, protection

TEST_TOKEN = "test-token-" + "0" * 32

BACKEND_DIR = Path(__file__).resolve().parent.parent


class BackendTestCase(unittest.TestCase):
    """Fresh conversation store, fake Groq and a fake clock for every test."""

    def setUp(self):
        self.groq = fakes.FakeGroq()
        self.clock = fakes.FakeClock()
        self._saved = (main.client, main.time, main.MAX_CONVERSATIONS)
        main.client = self.groq
        main.time = self.clock
        main.conversations.clear()
        fakes.reset_sheet()
        leads.clear()
        lead_events.clear()
        protection.limiter.clear()
        os.environ["NOVA_API_TOKEN"] = TEST_TOKEN
        self.client = TestClient(main.app, headers={"Authorization": f"Bearer {TEST_TOKEN}"})

    def tearDown(self):
        main.client, main.time, main.MAX_CONVERSATIONS = self._saved
        main.conversations.clear()

    def chat(self, message, conversation_id=None):
        return self.client.post(
            "/chat", json={"message": message, "conversation_id": conversation_id}
        )
