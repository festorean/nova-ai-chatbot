import {
  CHAT_CONVERSATION_ID_MAX,
  CHAT_MESSAGE_MAX,
  parseChatCards,
  parseChatComparison,
  parseViewingDraft,
  type ChatErrorCode,
} from "@/lib/chat";
import { BACKEND_URL, backendHeaders } from "@/lib/backend";

/**
 * POST /api/chat
 *
 * A thin proxy to the FastAPI backend's POST /chat:
 *   { message, conversationId? } → { message, conversation_id } upstream
 *   { reply, conversation_id, properties?, comparison? }
 *     → { reply, conversationId, properties, comparison } back to the browser,
 *       checked by parseChatCards and parseChatComparison
 *
 * The backend owns Nova's instructions and the conversation history; this
 * handler only validates the request and forwards the visitor's own text.
 * The backend URL is read from a server-only variable and never reaches the
 * browser; the Groq key stays in the backend's own environment.
 */

const BACKEND_TIMEOUT_MS = 60_000;
const MAX_BODY_BYTES = 8_000;
const CONVERSATION_ID = new RegExp(`^[A-Za-z0-9-]{1,${CHAT_CONVERSATION_ID_MAX}}$`);

function fail(error: ChatErrorCode, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  // Only this site's own pages may use the proxy (browsers always send
  // Origin on cross-site POSTs), so others can't spend the backend's quota.
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) return fail("invalid", 403);
    } catch {
      return fail("invalid", 403);
    }
  }

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return fail("invalid", 413);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("invalid", 400);
  }
  if (!body || typeof body !== "object") return fail("invalid", 400);

  const { message, conversationId } = body as { message?: unknown; conversationId?: unknown };
  const text = typeof message === "string" ? message.trim() : "";
  if (!text || text.length > CHAT_MESSAGE_MAX) return fail("invalid", 400);
  if (
    conversationId !== undefined &&
    (typeof conversationId !== "string" || !CONVERSATION_ID.test(conversationId))
  ) {
    return fail("invalid", 400);
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${BACKEND_URL}/chat`, {
      method: "POST",
      headers: backendHeaders(request.headers),
      body: JSON.stringify({ message: text, conversation_id: conversationId ?? null }),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "TimeoutError";
    console.error("[api/chat] backend request failed:", timedOut ? "timeout" : error);
    return timedOut ? fail("timeout", 504) : fail("unavailable", 503);
  }

  if (!upstream.ok) {
    // The backend's own error detail stays server-side.
    console.error("[api/chat] backend responded", upstream.status);
    if (upstream.status === 429) return fail("busy", 429);
    if (upstream.status === 401 || upstream.status === 503) return fail("unavailable", 503);
    return upstream.status === 400 || upstream.status === 422
      ? fail("invalid", 400)
      : fail("failed", 502);
  }

  const data = (await upstream.json().catch(() => null)) as {
    reply?: unknown;
    conversation_id?: unknown;
    properties?: unknown;
    comparison?: unknown;
    viewing_request?: unknown;
  } | null;
  const reply = typeof data?.reply === "string" ? data.reply.trim() : "";
  const nextId = typeof data?.conversation_id === "string" ? data.conversation_id : "";
  if (!reply || !CONVERSATION_ID.test(nextId)) return fail("failed", 502);

  return Response.json(
    // Cards and comparisons are checked here; a backend without them sends none.
    {
      reply,
      conversationId: nextId,
      properties: parseChatCards(data?.properties),
      comparison: parseChatComparison(data?.comparison),
      viewingRequest: parseViewingDraft(data?.viewing_request),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
