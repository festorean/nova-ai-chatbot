"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { catalogue } from "@/lib/catalogue";
import {
  findInterest,
  UNCONFIRMED_MESSAGE,
  validateAll,
  type EnquiryState,
  type EnquiryValues,
  type InterestOption,
} from "@/lib/enquiry";
import { CONSENT_VERSION_FORMAT, IDEMPOTENCY_KEY, isUnconfirmed, type LeadErrorCode } from "@/lib/leads";
import { forwardLead } from "@/lib/leads-server";

/**
 * Submits the website enquiry form to the backend's POST /leads, the same
 * lead storage the chat uses. Everything is checked here first (and again by
 * the backend). A listing choice is resolved against the canonical catalogue
 * by its slug, so only a real listing id is ever sent.
 *
 * The visitor is told their enquiry was received only when the backend
 * confirms it was saved; any failure is reported honestly.
 */

// Every catalogue listing, by slug: the authoritative list for the server.
const LISTINGS: readonly InterestOption[] = catalogue.map((p) => ({ value: p.slug, label: p.title }));

const FAILURE_COPY: Record<LeadErrorCode, string> = {
  invalid: "Some details didn’t pass our checks, so nothing was saved. Please review them and try again.",
  in_progress: "Your enquiry is still being sent. Please wait a moment before trying again.",
  unavailable: "We couldn’t send your enquiry just now, so nothing was saved. Please try again shortly.",
  failed: UNCONFIRMED_MESSAGE,
};

// The same, once an earlier attempt may have been saved.
const FAILURE_COPY_MAYBE_SAVED: Record<LeadErrorCode, string> = {
  ...FAILURE_COPY,
  invalid: "Some details didn’t pass our checks this time. An earlier attempt may already have been saved.",
  unavailable:
    "We couldn’t send your enquiry just now. An earlier attempt may already have been saved. Please try again shortly: the same details won’t be recorded twice.",
};

export async function submitEnquiry(prev: EnquiryState, formData: FormData): Promise<EnquiryState> {
  const maybeSaved = (prev.status === "invalid" || prev.status === "failed") && prev.maybeSaved === true;
  const copy = maybeSaved ? FAILURE_COPY_MAYBE_SAVED : FAILURE_COPY;
  const read = (key: string) => {
    const v = formData.get(key);
    return typeof v === "string" ? v : "";
  };

  const values: EnquiryValues = {
    name: read("name"),
    email: read("email"),
    phone: read("phone"),
    interest: read("interest"),
    budget: read("budget"),
    intent: read("intent"),
    timeline: read("timeline"),
    message: read("message"),
    consent: read("consent"),
  };

  const errors = validateAll(values, LISTINGS);
  if (Object.keys(errors).length > 0) {
    return { status: "invalid", values, errors, maybeSaved };
  }

  // The browser's id for this enquiry, so a retried or double-sent form saves
  // once. Without JavaScript there is none: the server makes one, and that
  // submission has no duplicate protection.
  const sent = read("submissionId");
  if (sent && !IDEMPOTENCY_KEY.test(sent)) {
    return { status: "failed", values, message: copy.invalid, maybeSaved };
  }
  const submissionId = sent || randomUUID();
  // The statement on the page they filled in, which may be older than ours.
  const consentVersion = read("consentVersion");
  if (!CONSENT_VERSION_FORMAT.test(consentVersion)) {
    return { status: "failed", values, message: copy.invalid, maybeSaved };
  }

  const interest = findInterest(values.interest.trim(), LISTINGS)!;
  const listing = catalogue.find((p) => p.slug === interest.value);

  const result = await forwardLead(
    {
      source: "website",
      full_name: values.name.trim(),
      email: values.email.trim(),
      phone: values.phone.trim(),
      property_interest: listing ? listing.title : interest.label,
      property_id: listing?.id,
      budget: values.budget.trim(),
      intent: values.intent.trim(),
      purchase_timeline: values.timeline.trim(),
      conversion_summary: values.message.trim(),
      consent: true,
      consent_version: consentVersion,
    },
    submissionId,
    await headers(),
  );

  if (!result.ok) {
    return {
      status: "failed",
      values,
      message: copy[result.error],
      maybeSaved: maybeSaved || isUnconfirmed(result.error),
    };
  }
  const firstName = values.name.trim().split(/\s+/)[0];
  return { status: "received", firstName, reference: result.reference };
}
