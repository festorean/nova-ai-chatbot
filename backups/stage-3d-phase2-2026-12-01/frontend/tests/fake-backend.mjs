// A stand-in for the FastAPI backend during Playwright runs, so automated
// tests can never reach the real backend, Groq or the Google Sheet.
//
// POST /leads   records the request and answers like the backend. The full
//               name steers the outcome: containing "Fail" → 502, "Down" →
//               503, "Slow" → answers after 1.5 s, "Lost" → saved but the reply
//               fails (502), then 503 from the second try on, "Busy" → 429.
//               Requests without the test token get 401. Repeats of an
//               Idempotency-Key get the first answer back, like the backend.
// GET  /__leads every request received (for assertions)
// GET  /health  503: the live end-to-end test must not mistake this for FastAPI
// POST /chat    503: chat tests mock /api/chat in the browser instead

import http from "node:http";
import { randomBytes } from "node:crypto";

const PORT = Number(process.env.FAKE_BACKEND_PORT ?? 8799);
const TOKEN = process.env.NOVA_API_TOKEN;
const received = [];
const byKey = new Map();

const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

http
  .createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", async () => {
      if (req.method === "GET" && req.url === "/__leads") return send(res, 200, received);
      if (req.method === "GET" && req.url === "/__ping") return send(res, 200, { fake: true });
      if (req.url === "/health") return send(res, 503, { fake: true });
      if (req.method !== "POST" || req.url !== "/leads") return send(res, 503, { detail: "fake backend" });

      if (!TOKEN || req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { detail: "token" });

      let body = null;
      try {
        body = JSON.parse(raw);
      } catch {
        return send(res, 422, { detail: "invalid JSON" });
      }
      const key = req.headers["idempotency-key"] ?? null;
      received.push({ key, body, visitor: req.headers["x-nova-visitor"] ?? null, at: Date.now() });

      const name = String(body?.full_name ?? "");
      if (name.includes("Slow")) await new Promise((r) => setTimeout(r, 1500));
      if (name.includes("Busy")) return send(res, 429, { detail: "busy" });
      if (name.includes("Fail")) return send(res, 502, { detail: "Unable to save lead at this time." });
      if (name.includes("Lost")) {
        const tries = received.filter((r) => r.body.email === body.email).length;
        return send(res, tries === 1 ? 502 : 503, { detail: "lost" });
      }
      if (name.includes("Down")) return send(res, 503, { detail: "Lead storage is not ready." });
      if (body?.consent !== true) return send(res, 400, { detail: "consent" });

      if (key && byKey.has(key)) return send(res, 200, byKey.get(key));
      const result = {
        success: true,
        lead_id: `NOVA-${randomBytes(4).toString("hex").toUpperCase()}`,
        message: "Lead successfully saved.",
      };
      // Chat enquiries are noted in a conversation, like the backend does.
      if (body.source === "chat" || body.source === "handoff") {
        result.conversation_id = body.conversation_id ?? "conv-from-enquiry";
      }
      if (key) byKey.set(key, result);
      send(res, 200, result);
    });
  })
  .listen(PORT, "127.0.0.1", () => console.log(`fake backend on ${PORT}`));
