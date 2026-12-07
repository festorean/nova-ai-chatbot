import {
  checkViewing,
  IDEMPOTENCY_KEY,
  PROPERTY_ID,
  viewingFieldOrder,
  type LeadErrorCode,
  type ViewingFields,
} from "@/lib/leads";
import { forwardLead } from "@/lib/leads-server";

/**
 * POST /api/leads
 *
 * Submits a viewing request the visitor reviewed in the chat, after THEY
 * ticked the consent box and pressed Submit. Nova (the model) never calls
 * this: it can only prepare the review form.
 *
 * The request is checked here, then again by the backend, which also checks
 * the property id against the catalogue and stores the lead. Success is only
 * reported when the backend confirms the save.
 */

const MAX_BODY_BYTES = 6_000;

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
  const key = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
  if (!IDEMPOTENCY_KEY.test(key)) return fail("invalid", 400);
  const propertyId = typeof body.propertyId === "string" ? body.propertyId : "";
  if (!PROPERTY_ID.test(propertyId)) return fail("invalid", 400);

  const fields = {} as ViewingFields;
  for (const name of viewingFieldOrder) {
    const value = body[name];
    if (value !== undefined && typeof value !== "string") return fail("invalid", 400);
    fields[name] = (value ?? "").trim();
  }
  if (Object.keys(checkViewing(fields)).length > 0) return fail("invalid", 400);

  const result = await forwardLead(
    {
      source: "chat",
      property_id: propertyId,
      full_name: fields.fullName,
      email: fields.email,
      phone: fields.phone,
      preferred_location: fields.preferredLocation,
      budget: fields.budget,
      purchase_timeline: fields.purchaseTimeline,
      preferred_viewing_date: fields.preferredViewingDate,
      preferred_viewing_time: fields.preferredViewingTime,
      consent: true,
    },
    key,
    request.headers,
  );

  if (!result.ok) {
    const status = { invalid: 400, in_progress: 409, unavailable: 503, failed: 502 }[result.error];
    return fail(result.error, status);
  }
  return Response.json(
    { status: "received", reference: result.reference },
    { headers: { "Cache-Control": "no-store" } },
  );
}
