import {
  checkChatFields,
  CONSENT_VERSION_FORMAT,
  CONVERSATION_ID,
  emptyChatFields,
  FIELDS_OF,
  IDEMPOTENCY_KEY,
  PROPERTY_ID,
  type LeadErrorCode,
} from "@/lib/leads";
import { forwardLead } from "@/lib/leads-server";

/**
 * POST /api/leads
 *
 * Submits an enquiry the visitor reviewed in the chat (a viewing request, or
 * a request to talk to a person), after THEY
 * ticked the consent box and pressed Submit. Nova (the model) never calls
 * this: it can only prepare the form.
 *
 * The request is checked here, then again by the backend, which also checks
 * the property id against the catalogue and stores the lead. Success is only
 * reported when the backend confirms the save.
 */

const MAX_BODY_BYTES = 10_000;

function fail(error: LeadErrorCode, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  // Only this site's own pages may submit.
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) return fail("invalid", 403);
    } catch {
      return fail("invalid", 403);
    }
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return fail("invalid", 413);

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail("invalid", 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return fail("invalid", 400);
  }

  // Consent must be exactly true: the visitor ticked the box.
  if (body.consent !== true) return fail("invalid", 400);
  const consentVersion = typeof body.consentVersion === "string" ? body.consentVersion : "";
  if (!CONSENT_VERSION_FORMAT.test(consentVersion)) return fail("invalid", 400);
  const key = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
  if (!IDEMPOTENCY_KEY.test(key)) return fail("invalid", 400);
  const propertyId = typeof body.propertyId === "string" ? body.propertyId : "";
  const { kind, conversationId } = body;
  if (kind !== "viewing" && kind !== "handoff") return fail("invalid", 400);
  // A person can be asked for without naming a listing; a viewing can't.
  if (!(kind === "handoff" && propertyId === "") && !PROPERTY_ID.test(propertyId)) return fail("invalid", 400);
  if (conversationId !== undefined && (typeof conversationId !== "string" || !CONVERSATION_ID.test(conversationId))) {
    return fail("invalid", 400);
  }

  const fields = { ...emptyChatFields };
  for (const name of FIELDS_OF[kind]) {
    const value = body[name];
    if (value !== undefined && typeof value !== "string") return fail("invalid", 400);
    fields[name] = (value ?? "").trim();
  }
  if (Object.keys(checkChatFields(kind, fields)).length > 0) return fail("invalid", 400);

  const result = await forwardLead(
    {
      source: kind === "handoff" ? "handoff" : "chat",
      conversation_id: conversationId,
      property_id: propertyId,
      full_name: fields.fullName,
      email: fields.email,
      phone: fields.phone,
      intent: fields.intent,
      preferred_location: fields.preferredLocation,
      budget: fields.budget,
      purchase_timeline: fields.purchaseTimeline,
      preferred_viewing_date: fields.preferredViewingDate,
      preferred_viewing_time: fields.preferredViewingTime,
      conversion_summary: fields.message,
      consent: true,
      consent_version: consentVersion,
    },
    key,
    request.headers,
  );

  if (!result.ok) {
    const status = { invalid: 400, in_progress: 409, unavailable: 503, failed: 502 }[result.error];
    return fail(result.error, status);
  }
  return Response.json(
    { status: "received", reference: result.reference, conversationId: result.conversationId },
    { headers: { "Cache-Control": "no-store" } },
  );
}
