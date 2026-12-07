/**
 * Lead (enquiry) rules shared by the chat's viewing-request form, the website
 * enquiry form and the server code that forwards them to the backend. Plain
 * module: safe to import on the client. The backend checks everything again.
 */

/** The consent statement the visitor must tick. Never pre-ticked. */
export const CONSENT_TEXT =
  "I agree that Nova Properties may store and use the information I’ve provided to respond to my property enquiry and arrange a viewing.";

export type ViewingField =
  | "fullName"
  | "email"
  | "phone"
  | "preferredLocation"
  | "budget"
  | "purchaseTimeline"
  | "preferredViewingDate"
  | "preferredViewingTime";

export type ViewingFields = Record<ViewingField, string>;
export type ViewingErrors = Partial<Record<ViewingField, string>>;

export const emptyViewingFields: ViewingFields = {
  fullName: "",
  email: "",
  phone: "",
  preferredLocation: "",
  budget: "",
  purchaseTimeline: "",
  preferredViewingDate: "",
  preferredViewingTime: "",
};

export const viewingFieldOrder: ViewingField[] = [
  "fullName",
  "email",
  "phone",
  "preferredLocation",
  "budget",
  "purchaseTimeline",
  "preferredViewingDate",
  "preferredViewingTime",
];

export const LIMITS = { name: 100, email: 254, phone: 30, location: 120, budget: 100, timeline: 100 } as const;

const EMAIL = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[A-Za-z]{2,}$/;
const PHONE_CHARS = /^\+?[0-9 ().-]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** Today in UTC (YYYY-MM-DD): the backend judges dates in UTC too. */
export const todayUtc = () => new Date().toISOString().slice(0, 10);
const maxViewingDate = () => new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);

export function checkName(value: string): string | undefined {
  const v = value.trim();
  if (!v) return "Please tell us your name.";
  if (v.length < 2) return "Please write your name in full.";
  if (v.length > LIMITS.name) return "Please keep your name to 100 characters or fewer.";
}

export function checkEmail(value: string): string | undefined {
  const v = value.trim();
  if (!v) return "Please add your email address so we know where to reply.";
  if (v.length > LIMITS.email || !EMAIL.test(v))
    return "This email address doesn’t look complete. Please check it, for example name@example.com.";
}

export function checkPhone(value: string): string | undefined {
  const v = value.trim();
  if (!v) return "Please add a phone number so the team can arrange a time.";
  const digits = v.replace(/\D/g, "").length;
  if (v.length > LIMITS.phone || !PHONE_CHARS.test(v) || digits < 7 || digits > 15)
    return "Please check this phone number. Use digits, with the country code if you have one, for example +44 20 7946 0000.";
}

const checkRequiredText = (label: string, max: number) => (value: string) => {
  const v = value.trim();
  if (!v) return `Please add your ${label}.`;
  if (v.length > max) return `Please keep your ${label} to ${max} characters or fewer.`;
};

export function checkViewingDate(value: string): string | undefined {
  const v = value.trim();
  if (!v) return;
  if (!DATE.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v)
    return "Please choose a date from the calendar.";
  if (v < todayUtc()) return "Please choose a date from today onwards.";
  if (v > maxViewingDate()) return "Please choose a date within the next year.";
}

export function checkViewingTime(value: string): string | undefined {
  const v = value.trim();
  if (v && !TIME.test(v)) return "Please choose a time, for example 14:30.";
}

const VIEWING_CHECKS: Record<ViewingField, (value: string) => string | undefined> = {
  fullName: checkName,
  email: checkEmail,
  phone: checkPhone,
  preferredLocation: checkRequiredText("preferred location", LIMITS.location),
  budget: checkRequiredText("budget", LIMITS.budget),
  purchaseTimeline: checkRequiredText("purchase timeline", LIMITS.timeline),
  preferredViewingDate: checkViewingDate,
  preferredViewingTime: checkViewingTime,
};

export const checkViewingField = (field: ViewingField, value: string) => VIEWING_CHECKS[field](value);

export function checkViewing(fields: ViewingFields): ViewingErrors {
  const errors: ViewingErrors = {};
  for (const field of viewingFieldOrder) {
    const message = checkViewingField(field, fields[field] ?? "");
    if (message) errors[field] = message;
  }
  return errors;
}

/** Idempotency keys: one per enquiry, reused when the same details are retried. */
export const IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{8,64}$/;
export const PROPERTY_ID = /^[A-Z]{2,10}-[0-9]{1,6}$/;
export const LEAD_REFERENCE = /^NOVA-[A-F0-9]{8,12}$/;

/** What the browser sends to /api/leads for a chat viewing request. */
export type ViewingSubmission = ViewingFields & {
  propertyId: string;
  consent: true;
  idempotencyKey: string;
};

export type LeadResult =
  | { status: "received"; reference: string }
  | { error: LeadErrorCode };

/** After these, an enquiry may already have been saved without our knowing. */
export const isUnconfirmed = (error: LeadErrorCode) => error === "failed" || error === "in_progress";

export type LeadErrorCode =
  | "invalid" // the details didn't pass the server's checks
  | "in_progress" // the same enquiry is still being saved
  | "unavailable" // certainly not saved: the service is down or storage isn't ready
  | "failed"; // not confirmed: it may or may not have been saved
