"use client";

import { useActionState, useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { submitEnquiry } from "@/app/actions/enquiry";
import {
  emptyValues,
  fieldOrder,
  findInterest,
  interestGroupsWith,
  MESSAGE_MAX,
  UNCONFIRMED_MESSAGE,
  validateAll,
  validateField,
  type EnquiryErrors,
  type EnquiryField,
  type EnquiryState,
  type EnquiryValues,
  type InterestOption,
} from "@/lib/enquiry";
import { CONSENT_TEXT, CONSENT_VERSION, INTENTS, LIMITS, TIMELINES } from "@/lib/leads";
import { PrivacyLink } from "@/components/ui/PrivacyLink";
import { ArrowIcon } from "@/components/ui/ArrowIcon";

const initialState: EnquiryState = { status: "idle", values: emptyValues };

const fieldBase =
  "peer block w-full border-0 border-b bg-transparent px-0 pb-3 pt-2 text-[0.9375rem] text-ink placeholder:text-muted focus:outline-none focus-visible:outline-none transition-colors duration-300";

function FieldError({ id, message }: { id: string; message?: string }) {
  return (
    <p id={id} className="mt-2 min-h-[1.25rem] text-[0.8125rem] leading-snug text-error">
      {message}
    </p>
  );
}

function SelectArrow() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="pointer-events-none absolute right-1 top-1/2 size-3.5 -translate-y-1/2 stroke-ink"
      fill="none"
      strokeWidth="1.25"
    >
      <path d="m3.5 6 4.5 4.5L12.5 6" />
    </svg>
  );
}

const newSubmissionId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 14)}`;

/** Remounting with a new key is the cleanest way to reset useActionState. */
export function EnquiryForm({ listings }: { listings: readonly InterestOption[] }) {
  const [session, setSession] = useState(0);
  return <EnquiryFormInner key={session} listings={listings} onReset={() => setSession((n) => n + 1)} />;
}

function EnquiryFormInner({ listings, onReset }: { listings: readonly InterestOption[]; onReset: () => void }) {
  // formAction serves visitors without JavaScript. With it, onSubmit sends the
  // form itself, so a dropped connection becomes a message: an action that
  // fails to reach the server would otherwise replace the whole page.
  const [serverState, formAction] = useActionState(submitEnquiry, initialState);
  const [clientState, setClientState] = useState<EnquiryState | null>(null);
  const [pending, startSending] = useTransition();
  const sending = useRef(false);
  const state = clientState ?? serverState;
  // Client-side errors give instant feedback; the server re-checks everything.
  const [clientErrors, setClientErrors] = useState<EnquiryErrors>({});
  const formRef = useRef<HTMLFormElement>(null);
  const interestRef = useRef<HTMLSelectElement>(null);
  const confirmationRef = useRef<HTMLHeadingElement>(null);
  const failureRef = useRef<HTMLParagraphElement>(null);
  const submissionRef = useRef<{ details: string; id: string } | null>(null);
  const groups = interestGroupsWith(listings);

  const serverErrors = state.status === "invalid" ? state.errors : {};
  // A client entry (even `undefined`, meaning "now valid") overrides the server's.
  const errors: EnquiryErrors = { ...serverErrors, ...clientErrors };
  const values: EnquiryValues =
    state.status === "invalid" || state.status === "failed" ? state.values : emptyValues;

  // Links elsewhere on the page carry data-interest="…": pre-select it here.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest<HTMLAnchorElement>("a[data-interest]");
      const value = link?.dataset.interest;
      if (value && findInterest(value, listings) && interestRef.current) {
        interestRef.current.value = value;
        setClientErrors((prev) => ({ ...prev, interest: undefined }));
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [listings]);

  // After the server confirms, move focus to the confirmation; after a
  // failure, to the message saying so.
  useEffect(() => {
    if (state.status === "received") confirmationRef.current?.focus();
    if (state.status === "failed") failureRef.current?.focus();
  }, [state]);

  // Server returned errors (e.g. JavaScript checks bypassed): focus the first.
  useEffect(() => {
    if (state.status !== "invalid") return;
    const first = fieldOrder.find((f) => state.errors[f]);
    if (first) formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  }, [state]);

  const check = (field: EnquiryField, value: string) =>
    setClientErrors((prev) => ({ ...prev, [field]: validateField(field, value, listings) }));

  // Validate when leaving a field (not while typing), and clear an error as
  // soon as the input becomes valid.
  const onBlur = (field: EnquiryField) => (e: { currentTarget: { value: string } }) => {
    if (e.currentTarget.value.trim() || field === "interest") check(field, e.currentTarget.value);
  };
  const onChange = (field: EnquiryField) => (e: { currentTarget: { value: string } }) => {
    // Only re-check a field that is already showing an error, so the message
    // updates or clears immediately while the visitor corrects it.
    if (errors[field]) check(field, e.currentTarget.value);
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending.current) return; // a second click while sending does nothing
    // One id for this enquiry, made on the first submit and kept for retries,
    // so a retried or double-sent enquiry is saved only once. (Made here, not
    // while rendering: the page is prerendered and shared by every visitor.)
    // Retrying the same details reuses the id; changed details are a new enquiry.
    const details = JSON.stringify(fieldOrder.map((f) => String(new FormData(e.currentTarget).get(f) ?? "").trim()));
    if (submissionRef.current?.details !== details) submissionRef.current = { details, id: newSubmissionId() };
    const id = e.currentTarget.elements.namedItem("submissionId");
    if (id instanceof HTMLInputElement) id.value = submissionRef.current.id;
    const data = new FormData(e.currentTarget);
    const read = (key: EnquiryField) => String(data.get(key) ?? "");
    const all = validateAll(
      Object.fromEntries(fieldOrder.map((f) => [f, read(f)])) as EnquiryValues,
      listings,
    );
    const next: EnquiryErrors = {};
    for (const f of fieldOrder) next[f] = all[f];
    setClientErrors(next);
    const first = fieldOrder.find((f) => all[f]);
    if (first) {
      e.currentTarget.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }

    sending.current = true;
    startSending(async () => {
      let next: EnquiryState;
      try {
        next = await submitEnquiry(state, data);
      } catch {
        // No answer: it may or may not have been saved.
        next = {
          status: "failed",
          values: Object.fromEntries(fieldOrder.map((f) => [f, read(f)])) as EnquiryValues,
          message: UNCONFIRMED_MESSAGE,
          maybeSaved: true,
        };
      } finally {
        sending.current = false;
      }
      setClientState(next);
    });
  };

  if (state.status === "received") {
    return (
      <div role="status" className="border-t border-ink pt-8">
        <h3
          ref={confirmationRef}
          tabIndex={-1}
          className="font-display text-[2rem] leading-tight text-ink focus:outline-none"
        >
          Thank you, {state.firstName}.
        </h3>
        <p className="mt-4 max-w-[30rem] text-[0.9375rem] leading-relaxed text-muted">
          Your enquiry has been received and saved. This is a demonstration site and its listings
          are fictional.
        </p>
        <p className="mt-2 text-[0.8125rem] text-muted">Reference {state.reference}</p>
        <button
          type="button"
          onClick={onReset}
          className="group mt-8 inline-flex items-center gap-2.5 border-b border-ink pb-2 text-[0.9375rem] text-ink"
        >
          Start a new enquiry
          <ArrowIcon direction="right" className="size-3.5 transition-transform duration-500 ease-editorial group-hover:translate-x-0.5" />
        </button>
      </div>
    );
  }

  const describe = (field: EnquiryField, extra?: string) =>
    [errors[field] ? `${field}-error` : null, extra].filter(Boolean).join(" ") || undefined;
  const borderFor = (field: EnquiryField) =>
    errors[field]
      ? "border-error focus:shadow-[inset_0_-1px_0_0_var(--color-error)]"
      : "border-rule hover:border-muted focus:border-ink focus:shadow-[inset_0_-1px_0_0_var(--color-ink)]";

  const optionalLabel = (id: string) => (
    <span id={id} className="text-[0.75rem] text-muted">
      Optional
    </span>
  );

  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={onSubmit}
      noValidate
      aria-describedby="enquiry-note"
      className="grid gap-x-8 gap-y-4 sm:grid-cols-2"
    >
      <input type="hidden" name="submissionId" defaultValue="" />
      <input type="hidden" name="consentVersion" defaultValue={CONSENT_VERSION} />

      <div>
        <label htmlFor="name" className="eyebrow block text-muted">
          Your name
        </label>
        <input
          id="name"
          name="name"
          type="text"
          autoComplete="name"
          required
          maxLength={120}
          defaultValue={values.name}
          placeholder="First and last name"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={describe("name")}
          onBlur={onBlur("name")}
          onChange={onChange("name")}
          className={`${fieldBase} ${borderFor("name")}`}
        />
        <FieldError id="name-error" message={errors.name} />
      </div>

      <div>
        <label htmlFor="email" className="eyebrow block text-muted">
          Email address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          spellCheck={false}
          required
          defaultValue={values.email}
          placeholder="you@example.com"
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={describe("email")}
          onBlur={onBlur("email")}
          onChange={onChange("email")}
          className={`${fieldBase} ${borderFor("email")}`}
        />
        <FieldError id="email-error" message={errors.email} />
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-4">
          <label htmlFor="phone" className="eyebrow block text-muted">
            Phone number
          </label>
          {optionalLabel("phone-hint")}
        </div>
        <input
          id="phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          maxLength={LIMITS.phone}
          defaultValue={values.phone}
          placeholder="+44 20 7946 0000"
          aria-invalid={errors.phone ? true : undefined}
          aria-describedby={describe("phone", "phone-hint")}
          onBlur={onBlur("phone")}
          onChange={onChange("phone")}
          className={`${fieldBase} ${borderFor("phone")}`}
        />
        <FieldError id="phone-error" message={errors.phone} />
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-4">
          <label htmlFor="budget" className="eyebrow block text-muted">
            Budget
          </label>
          {optionalLabel("budget-hint")}
        </div>
        <input
          id="budget"
          name="budget"
          type="text"
          maxLength={LIMITS.budget}
          defaultValue={values.budget}
          placeholder="For example €2–3 million"
          aria-invalid={errors.budget ? true : undefined}
          aria-describedby={describe("budget", "budget-hint")}
          onBlur={onBlur("budget")}
          onChange={onChange("budget")}
          className={`${fieldBase} ${borderFor("budget")}`}
        />
        <FieldError id="budget-error" message={errors.budget} />
      </div>

      <div className="sm:col-span-2">
        <label htmlFor="interest" className="eyebrow block text-muted">
          I’m interested in
        </label>
        <div className="relative">
          <select
            // React resets the form after each send; a select only resets to the
            // visitor's own choice if it was mounted with it.
            key={values.interest}
            ref={interestRef}
            id="interest"
            name="interest"
            required
            defaultValue={values.interest}
            aria-invalid={errors.interest ? true : undefined}
            aria-describedby={describe("interest")}
            onBlur={onBlur("interest")}
            onChange={onChange("interest")}
            className={`${fieldBase} ${borderFor("interest")} cursor-pointer appearance-none pr-10`}
          >
            {groups.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <SelectArrow />
        </div>
        <FieldError id="interest-error" message={errors.interest} />
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-4">
          <label htmlFor="intent" className="eyebrow block text-muted">
            Buying or renting
          </label>
          {optionalLabel("intent-hint")}
        </div>
        <div className="relative">
          <select
            key={values.intent}
            id="intent"
            name="intent"
            defaultValue={values.intent}
            aria-invalid={errors.intent ? true : undefined}
            aria-describedby={describe("intent", "intent-hint")}
            onChange={onChange("intent")}
            className={`${fieldBase} ${borderFor("intent")} cursor-pointer appearance-none pr-10`}
          >
            <option value="">Choose…</option>
            {INTENTS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <SelectArrow />
        </div>
        <FieldError id="intent-error" message={errors.intent} />
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-4">
          <label htmlFor="timeline" className="eyebrow block text-muted">
            Timeline
          </label>
          {optionalLabel("timeline-hint")}
        </div>
        <div className="relative">
          <select
            key={values.timeline}
            id="timeline"
            name="timeline"
            defaultValue={values.timeline}
            aria-invalid={errors.timeline ? true : undefined}
            aria-describedby={describe("timeline", "timeline-hint")}
            onChange={onChange("timeline")}
            className={`${fieldBase} ${borderFor("timeline")} cursor-pointer appearance-none pr-10`}
          >
            <option value="">Choose…</option>
            {TIMELINES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <SelectArrow />
        </div>
        <FieldError id="timeline-error" message={errors.timeline} />
      </div>

      <div className="sm:col-span-2">
        <div className="flex items-baseline justify-between gap-4">
          <label htmlFor="message" className="eyebrow block text-muted">
            Your message
          </label>
          {optionalLabel("message-hint")}
        </div>
        <textarea
          id="message"
          name="message"
          rows={3}
          maxLength={MESSAGE_MAX + 200}
          defaultValue={values.message}
          placeholder="A view of the water, room for family, somewhere to slow down…"
          aria-invalid={errors.message ? true : undefined}
          aria-describedby={describe("message", "message-hint")}
          onBlur={onBlur("message")}
          onChange={onChange("message")}
          className={`${fieldBase} ${borderFor("message")} field-sizing-content min-h-[3.5rem] resize-none`}
        />
        <FieldError id="message-error" message={errors.message} />
      </div>

      <div className="sm:col-span-2">
        <div className="flex gap-3">
          <input
            id="consent"
            name="consent"
            type="checkbox"
            required
            defaultChecked={false}
            aria-invalid={errors.consent ? true : undefined}
            aria-describedby={describe("consent")}
            onChange={(e) => check("consent", e.currentTarget.checked ? "on" : "")}
            className="mt-1 size-4 shrink-0 accent-ink"
          />
          <label htmlFor="consent" className="text-[0.875rem] leading-relaxed text-ink">
            {CONSENT_TEXT}
          </label>
        </div>
        <FieldError id="consent-error" message={errors.consent} />
      </div>

      <div className="sm:col-span-2">
        {state.status === "failed" && (
          <p
            ref={failureRef}
            tabIndex={-1}
            role="alert"
            className="mb-4 border-l border-error pl-4 text-[0.875rem] leading-relaxed text-error focus:outline-none"
          >
            {state.message}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          aria-busy={pending || undefined}
          className="group flex w-full items-center justify-between gap-8 bg-ink px-6 py-[1.15rem] text-[0.75rem] font-medium uppercase tracking-[0.16em] text-chalk transition-colors duration-300 hover:bg-ink-deep disabled:cursor-progress disabled:opacity-80"
        >
          {pending ? "Sending your enquiry…" : "Begin the conversation"}
          <ArrowIcon className="size-3.5 text-bronze transition-transform duration-500 ease-editorial group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </button>
        <p id="enquiry-note" className="mt-4 text-[0.75rem] leading-relaxed text-muted">
          We never ask for passwords or payment details. <PrivacyLink />
        </p>
      </div>
    </form>
  );
}
