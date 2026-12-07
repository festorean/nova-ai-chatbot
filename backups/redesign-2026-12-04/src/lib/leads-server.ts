/**
 * Server-only: forwards a checked enquiry to the FastAPI backend's POST /leads,
 * the single place leads are stored. Used by the chat's /api/leads route and
 * the website enquiry form's server action. The backend URL comes from a
 * server-only variable; Google credentials stay in the backend.
 *
 * Never logs the visitor's details: only the outcome.
 */
import { BACKEND_URL, backendHeaders } from "./backend";
import { CONVERSATION_ID, LEAD_REFERENCE, type LeadErrorCode } from "./leads";

const TIMEOUT_MS = 30_000;

/** The backend's lead fields (snake_case). Consent is always the value true. */
export type BackendLead = {
  source: "chat" | "handoff" | "website";
  full_name: string;
  email: string;
  phone?: string;
  intent?: string;
  conversation_id?: string;
  property_id?: string;
  property_interest?: string;
  preferred_location?: string;
  budget?: string;
  purchase_timeline?: string;
  preferred_viewing_date?: string;
  preferred_viewing_time?: string;
  conversion_summary?: string;
  consent: true;
  consent_version: string;
};

export type ForwardResult = { ok: true; reference: string; conversationId: string | null } | { ok: false; error: LeadErrorCode };

export async function forwardLead(
  lead: BackendLead,
  idempotencyKey: string,
  visitor: Headers,
): Promise<ForwardResult> {
  // Leave out empty optional fields rather than sending "".
  const body = Object.fromEntries(
    Object.entries(lead).filter(([, v]) => !(typeof v === "string" && v.trim() === "")),
  );

  let response: Response;
  try {
    response = await fetch(`${BACKEND_URL}/leads`, {
      method: "POST",
      headers: { ...backendHeaders(visitor), "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    // Only a refused connection proves nothing was saved. A timeout or a
    // dropped connection may still have saved: the same key makes a retry safe.
    const cause = error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined;
    const refused = cause?.code === "ECONNREFUSED" || cause?.code === "ENOTFOUND";
    console.error("[leads] backend request failed:", refused ? "unreachable" : "no reply");
    return { ok: false, error: refused ? "unavailable" : "failed" };
  }

  if (!response.ok) {
    console.error("[leads] backend responded", response.status);
    if (response.status === 400 || response.status === 422) return { ok: false, error: "invalid" };
    if (response.status === 409) return { ok: false, error: "in_progress" };
    // Refused before saving anything: storage not ready, token not accepted,
    // or too many requests.
    if ([401, 429, 503].includes(response.status)) return { ok: false, error: "unavailable" };
    return { ok: false, error: "failed" };
  }

  const data = (await response.json().catch(() => null)) as {
    success?: unknown;
    lead_id?: unknown;
    conversation_id?: unknown;
  } | null;
  const reference = typeof data?.lead_id === "string" ? data.lead_id : "";
  // Only a confirmed save counts as success.
  if (data?.success !== true || !LEAD_REFERENCE.test(reference)) {
    console.error("[leads] backend gave an unexpected reply");
    return { ok: false, error: "failed" };
  }
  const id = data.conversation_id;
  return { ok: true, reference, conversationId: typeof id === "string" && CONVERSATION_ID.test(id) ? id : null };
}
