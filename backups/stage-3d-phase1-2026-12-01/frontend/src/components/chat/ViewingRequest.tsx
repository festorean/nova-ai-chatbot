"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { ViewingDraft } from "@/lib/chat";
import {
  checkViewing,
  checkViewingField,
  CONSENT_TEXT,
  isUnconfirmed,
  todayUtc,
  viewingFieldOrder,
  type LeadErrorCode,
  type LeadResult,
  type ViewingErrors,
  type ViewingField,
  type ViewingFields,
  type ViewingSubmission,
} from "@/lib/leads";
import { ArrowIcon } from "@/components/ui/ArrowIcon";
import { PrivacyLink } from "@/components/ui/PrivacyLink";
import { formatListingPrice } from "./listing-format";

/**
 * A viewing request inside the chat: the visitor checks (and can edit) the
 * details, ticks the consent box themselves, and submits. Nothing is saved
 * before that. Consent starts unticked and is never set by Nova.
 *
 * Steps: edit → review → sending → received | failed. Cancel at any point
 * before sending discards the request without saving anything.
 */

type Step = "edit" | "review" | "sending" | "received" | "failed" | "cancelled";

const LABELS: Record<ViewingField, string> = {
  fullName: "Full name",
  email: "Email",
  phone: "Phone",
  preferredLocation: "Preferred location",
  budget: "Budget",
  purchaseTimeline: "Purchase timeline",
  preferredViewingDate: "Preferred viewing date",
  preferredViewingTime: "Preferred viewing time",
};

const OPTIONAL: ReadonlySet<ViewingField> = new Set(["preferredViewingDate", "preferredViewingTime"]);

const INPUT: Partial<Record<ViewingField, { type: string; autoComplete?: string; inputMode?: "email" | "tel"; placeholder?: string }>> = {
  fullName: { type: "text", autoComplete: "name" },
  email: { type: "email", autoComplete: "email", inputMode: "email", placeholder: "you@example.com" },
  phone: { type: "tel", autoComplete: "tel", inputMode: "tel", placeholder: "+44 20 7946 0000" },
  preferredLocation: { type: "text" },
  budget: { type: "text", placeholder: "For example €4–5 million" },
  purchaseTimeline: { type: "text", placeholder: "For example within 6 months" },
  preferredViewingDate: { type: "date" },
  preferredViewingTime: { type: "time" },
};

const FAILURE_COPY: Record<LeadErrorCode | "network", string> = {
  invalid: "Some details didn’t pass our checks. Please review them and try again. Nothing was saved.",
  in_progress: "Your request is still being sent. Please wait a moment, then try again.",
  unavailable: "We couldn’t send your request just now. Nothing was saved. Please try again shortly.",
  failed: "We couldn’t confirm that your request was saved. Please try again: it won’t be recorded twice.",
  network: "We lost the connection, so we couldn’t confirm your request was saved. Please try again: it won’t be recorded twice.",
};

// Once an attempt has ended unconfirmed, nothing may claim "nothing was saved".
const FAILURE_COPY_MAYBE_SAVED: Record<LeadErrorCode | "network", string> = {
  ...FAILURE_COPY,
  invalid: "Some details didn’t pass our checks this time. An earlier attempt may already have been saved.",
  unavailable:
    "We couldn’t send your request just now. An earlier attempt may already have been saved. Please try again shortly: the same details won’t be recorded twice.",
};

const fieldClass =
  "mt-1 block w-full border-0 border-b bg-transparent px-0 py-2 text-[0.875rem] text-ink placeholder:text-muted/70 transition-colors duration-300 focus:outline-none focus-visible:outline-none";

const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 14)}`;

export function ViewingRequest({
  draft,
  focusOnOpen = false,
}: {
  draft: ViewingDraft;
  /** The visitor opened this form themselves, so move focus into it. */
  focusOnOpen?: boolean;
}) {
  const { property } = draft;
  const id = useId();
  // Pre-filled only with what the visitor gave, never guessed for them.
  const [fields, setFields] = useState<ViewingFields>(() => ({ ...draft.fields }));
  // Start on the review when Nova already has every required detail.
  const [step, setStep] = useState<Step>(() =>
    Object.keys(checkViewing(draft.fields)).length === 0 ? "review" : "edit",
  );
  const [errors, setErrors] = useState<ViewingErrors>({});
  const [consent, setConsent] = useState(false); // never pre-ticked
  const [consentError, setConsentError] = useState(false);
  const [failure, setFailure] = useState<LeadErrorCode | "network" | null>(null);
  const [reference, setReference] = useState("");
  const [maybeSaved, setMaybeSaved] = useState(false);

  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const sending = useRef(false);
  // One key per set of details: a retry of the same details reuses it, so
  // the backend never saves the same enquiry twice.
  const keyFor = useRef<{ details: string; key: string } | null>(null);

  // Move focus with the step, so keyboard and screen-reader users follow it.
  const lastStep = useRef<Step | null>(null);
  useEffect(() => {
    const opening = lastStep.current === null;
    if (lastStep.current === step) return;
    lastStep.current = step;
    if (opening && !focusOnOpen) return;
    if (step === "edit") sectionRef.current?.querySelector<HTMLElement>("input")?.focus();
    else if (step === "received" || step === "cancelled" || step === "failed") resultRef.current?.focus();
    else if (step === "review") headingRef.current?.focus();
  }, [step, focusOnOpen]);

  const update = (field: ViewingField, value: string) => {
    setFields((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: checkViewingField(field, value) }));
  };

  const toReview = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const found = checkViewing(fields);
    setErrors(found);
    const first = viewingFieldOrder.find((f) => found[f]);
    if (first) {
      sectionRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setConsent(false); // details changed or re-confirmed: consent is asked again
    setConsentError(false);
    setStep("review");
  };

  const valid = Object.keys(checkViewing(fields)).length === 0;
  const canSubmit = valid && consent && step === "review";

  const submit = async () => {
    if (sending.current) return; // a second click while sending does nothing
    if (!consent) {
      setConsentError(true);
      sectionRef.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
      return;
    }
    if (!canSubmit && step !== "failed") return;

    const trimmed = Object.fromEntries(
      viewingFieldOrder.map((f) => [f, fields[f].trim()]),
    ) as ViewingFields;
    const details = JSON.stringify({ propertyId: property.id, ...trimmed });
    if (keyFor.current?.details !== details) keyFor.current = { details, key: newKey() };

    const body: ViewingSubmission = {
      ...trimmed,
      propertyId: property.id,
      consent: true,
      idempotencyKey: keyFor.current.key,
    };

    sending.current = true;
    setStep("sending");
    setFailure(null);
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => null)) as LeadResult | null;
      if (res.ok && data && "status" in data && data.status === "received") {
        setReference(data.reference);
        setStep("received");
      } else {
        const error = data && "error" in data ? data.error : "failed";
        setFailure(error);
        if (isUnconfirmed(error)) setMaybeSaved(true);
        setStep("failed");
      }
    } catch {
      setFailure("network");
      setMaybeSaved(true);
      setStep("failed");
    } finally {
      sending.current = false;
    }
  };

  const title = `nova-viewing-${id}`;

  if (step === "cancelled") {
    return (
      <p ref={resultRef} tabIndex={-1} className="mt-5 border-t border-rule pt-4 text-[0.8125rem] text-muted focus:outline-none">
        {maybeSaved
          ? `Viewing request for ${property.title} closed. We couldn’t confirm whether it was saved.`
          : `Viewing request for ${property.title} cancelled. Nothing was saved.`}
      </p>
    );
  }

  if (step === "received") {
    const firstName = fields.fullName.trim().split(/\s+/)[0];
    return (
      <section aria-labelledby={title} className="mt-5 border-t border-rule pt-4">
        <h3 id={title} className="font-display text-[1.25rem] font-semibold leading-tight text-forest">
          Request received
        </h3>
        <p ref={resultRef} tabIndex={-1} role="status" className="mt-2 text-[0.875rem] leading-relaxed focus:outline-none">
          Thank you, {firstName}. Your viewing request for {property.title} has been received and
          saved. Your viewing isn’t booked. This is a demonstration site and its listings are
          fictional.
        </p>
        <p className="mt-2 text-[0.75rem] text-muted">Reference {reference}</p>
      </section>
    );
  }

  const optional = (f: ViewingField) => OPTIONAL.has(f);

  return (
    <section ref={sectionRef} aria-labelledby={title} className="mt-5 border-t border-rule pt-4">
      <h3
        id={title}
        ref={headingRef}
        tabIndex={-1}
        className="font-display text-[1.25rem] font-semibold leading-tight text-forest focus:outline-none"
      >
        {step === "edit" ? "Request a viewing" : "Check your viewing request"}
      </h3>

      <div className="mt-3 flex gap-3">
        <div className="relative h-14 w-16 shrink-0 overflow-hidden bg-stone">
          {property.image && (
            <Image src={property.image.src} alt="" fill sizes="64px" className="object-cover" />
          )}
        </div>
        <div className="min-w-0">
          <p className="eyebrow text-[0.5625rem] text-muted">{property.location}</p>
          <p className="mt-1 font-display text-[1rem] font-semibold leading-tight text-forest">{property.title}</p>
          <p className="mt-1 text-[0.75rem] text-muted">
            {formatListingPrice(property.price, property.currency, property.pricePeriod)} · Sample price
          </p>
        </div>
      </div>

      {step === "edit" ? (
        <form noValidate onSubmit={toReview} className="mt-4">
          <p className="text-[0.75rem] leading-snug text-muted">
            Nothing is sent until you review your details and submit.
          </p>
          <div className="mt-2 grid grid-cols-2 gap-x-4">
            {viewingFieldOrder.map((f) => {
              const inputId = `${id}-${f}`;
              const errorId = `${inputId}-error`;
              const half = f === "preferredViewingDate" || f === "preferredViewingTime";
              const spec = INPUT[f] ?? { type: "text" };
              return (
                <div key={f} className={`${half ? "col-span-1" : "col-span-2"} pt-3`}>
                  <label htmlFor={inputId} className="eyebrow flex justify-between gap-2 text-[0.5625rem] text-muted">
                    {LABELS[f]}
                    {optional(f) && <span className="normal-case tracking-normal">Optional</span>}
                  </label>
                  <input
                    id={inputId}
                    name={f}
                    type={spec.type}
                    autoComplete={spec.autoComplete}
                    inputMode={spec.inputMode}
                    placeholder={spec.placeholder}
                    min={f === "preferredViewingDate" ? todayUtc() : undefined}
                    value={fields[f]}
                    required={!optional(f)}
                    aria-invalid={errors[f] ? true : undefined}
                    aria-describedby={errors[f] ? errorId : undefined}
                    onChange={(e) => update(f, e.currentTarget.value)}
                    onBlur={(e) => {
                      // Read now: the event's target is gone once the update runs.
                      const value = e.currentTarget.value;
                      if (value.trim()) setErrors((prev) => ({ ...prev, [f]: checkViewingField(f, value) }));
                    }}
                    className={`${fieldClass} ${errors[f] ? "border-error" : "border-rule hover:border-muted focus:border-forest"}`}
                  />
                  {errors[f] && (
                    <p id={errorId} className="mt-1.5 text-[0.75rem] leading-snug text-error">
                      {errors[f]}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button
              type="submit"
              // Keep focus in the field until the click lands: leaving it could
              // show an error that moves this button away from the pointer.
              onMouseDown={(e) => e.preventDefault()}
              className="inline-flex items-center gap-2 bg-forest px-4 py-2.5 text-[0.8125rem] text-ivory transition-colors duration-300 hover:bg-forest-deep"
            >
              Review details
              <ArrowIcon direction="right" className="size-3" />
            </button>
            <CancelButton onCancel={() => setStep("cancelled")} />
          </div>
        </form>
      ) : (
        <div className="mt-4">
          <dl className="border-b border-rule">
            {viewingFieldOrder.map((f) =>
              fields[f].trim() ? (
                <div key={f} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 border-t border-rule py-2">
                  <dt className="eyebrow pt-0.5 text-[0.5625rem] text-muted">{LABELS[f]}</dt>
                  <dd className="min-w-0 break-words text-[0.8125rem] text-ink">{display(f, fields[f])}</dd>
                </div>
              ) : null,
            )}
          </dl>
          <button
            type="button"
            onClick={() => setStep("edit")}
            disabled={step === "sending"}
            className="mt-3 text-[0.8125rem] text-muted underline underline-offset-4 transition-colors hover:text-ink disabled:opacity-60"
          >
            Edit details
          </button>

          <div className="mt-4 flex gap-3">
            <input
              id={`${id}-consent`}
              type="checkbox"
              checked={consent}
              disabled={step === "sending"}
              aria-invalid={consentError || undefined}
              aria-describedby={consentError ? `${id}-consent-error` : undefined}
              onChange={(e) => {
                setConsent(e.currentTarget.checked);
                if (e.currentTarget.checked) setConsentError(false);
              }}
              className="mt-0.5 size-4 shrink-0 accent-forest"
            />
            <label htmlFor={`${id}-consent`} className="text-[0.75rem] leading-snug text-ink">
              {CONSENT_TEXT}
            </label>
          </div>
          <p className="mt-1.5 pl-7 text-[0.75rem] leading-snug text-muted">
            <PrivacyLink />
          </p>
          {consentError && (
            <p id={`${id}-consent-error`} className="mt-1.5 pl-7 text-[0.75rem] leading-snug text-error">
              Please tick the box to agree before you submit.
            </p>
          )}

          {step === "failed" && failure && (
            <p ref={resultRef} tabIndex={-1} role="alert" className="mt-4 border-l border-error pl-3 text-[0.8125rem] leading-snug text-error focus:outline-none">
              {(maybeSaved ? FAILURE_COPY_MAYBE_SAVED : FAILURE_COPY)[failure]}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button
              type="button"
              onClick={submit}
              aria-disabled={!consent || step === "sending" || undefined}
              aria-busy={step === "sending" || undefined}
              className="inline-flex items-center gap-2 bg-forest px-4 py-2.5 text-[0.8125rem] text-ivory transition-colors duration-300 hover:bg-forest-deep aria-disabled:bg-forest/45 aria-disabled:hover:bg-forest/45"
            >
              {step === "sending" ? "Sending…" : step === "failed" ? "Try again" : "Submit enquiry"}
              {step !== "sending" && <ArrowIcon direction="right" className="size-3" />}
            </button>
            {step !== "sending" && <CancelButton onCancel={() => setStep("cancelled")} />}
          </div>
          <p className="mt-3 text-[0.6875rem] leading-snug text-muted">
            This sends a viewing request; it doesn’t book a viewing.
          </p>
        </div>
      )}
    </section>
  );
}

function CancelButton({ onCancel }: { onCancel: () => void }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onCancel}
      className="text-[0.8125rem] text-muted underline-offset-4 transition-colors hover:text-ink hover:underline"
    >
      Cancel
    </button>
  );
}

/** Dates and times as people read them; the stored values stay ISO. */
function display(field: ViewingField, value: string) {
  if (field === "preferredViewingDate") {
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }
  return value;
}
