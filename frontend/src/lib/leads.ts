/**
 * Lead (enquiry) rules shared by the chat's enquiry forms, the website
 * enquiry form and the server code that forwards them to the backend. Plain
 * module: safe to import on the client. The backend checks everything again.
 */

/**
 * The consent statement the visitor must tick. Never pre-ticked. When it
 * changes, change the version too, and add it to CONSENT_VERSIONS in the
 * backend's services/leads.py.
 */
export const CONSENT_VERSION = "2026-12-01";
export const CONSENT_TEXT =
  "I agree that Nova Properties may store and use the information I’ve provided to handle my property enquiry or viewing request, as described in the privacy notice.";

/**
 * The fixed answers the forms offer. The same lists as the backend's
 * services/enquiry_form.py, which refuses anything else.
 */
export const TIMELINES = [
  "Within 3 months",
  "3 to 6 months",
  "6 to 12 months",
  "More than a year",
  "Just exploring",
  "Not sure yet",
] as const;

export const INTENTS = [
  { value: "buy", label: "Buying" },
  { value: "rent", label: "Renting" },
  { value: "other", label: "Something else" },
  { value: "unsure", label: "Not sure yet" },
] as const;

/** What a chat form is for: viewing a listing, or asking for a person. */
export type EnquiryKind = "viewing" | "handoff";

export type ChatField =
  | "fullName"
  | "email"
  | "phone"
  | "intent"
  | "purchaseTimeline"
  | "preferredLocation"
  | "budget"
  | "preferredViewingDate"
  | "preferredViewingTime"
  | "message";

export type ChatFields = Record<ChatField, string>;
export type ChatFieldErrors = Partial<Record<ChatField, string>>;

export const emptyChatFields: ChatFields = {
  fullName: "",
  email: "",
  phone: "",
  intent: "",
  purchaseTimeline: "",
  preferredLocation: "",
  budget: "",
  preferredViewingDate: "",
  preferredViewingTime: "",
  message: "",
};

/** The fields of each form, in order. */
export const FIELDS_OF: Record<EnquiryKind, readonly ChatField[]> = {
  viewing: [
    "fullName",
    "email",
    "phone",
    "intent",
    "purchaseTimeline",
    "preferredLocation",
    "budget",
    "preferredViewingDate",
    "preferredViewingTime",
  ],
  handoff: ["fullName", "email", "phone", "intent", "purchaseTimeline", "preferredLocation", "budget", "message"],
};

const OPTIONAL_OF: Record<EnquiryKind, readonly ChatField[]> = {
  viewing: ["phone", "preferredViewingDate", "preferredViewingTime"],
  handoff: ["phone", "preferredLocation", "budget", "message"],
};

export const isOptional = (kind: EnquiryKind, field: ChatField) => OPTIONAL_OF[kind].includes(field);

export const LIMITS = { name: 100, email: 254, phone: 30, location: 120, budget: 100, timeline: 100, message: 1000 } as const;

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
  if (!v) return "Please add your email address.";
  if (v.length > LIMITS.email || !EMAIL.test(v))
    return "This email address doesn’t look complete. Please check it, for example name@example.com.";
}

export function checkPhone(value: string): string | undefined {
  const v = value.trim();
  if (!v) return; // optional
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

export function checkIntent(value: string): string | undefined {
  if (!INTENTS.some((i) => i.value === value.trim())) return "Please choose one.";
}

export function checkTimeline(value: string): string | undefined {
  if (!(TIMELINES as readonly string[]).includes(value.trim())) return "Please choose a timeline.";
}

const CHECKS: Record<ChatField, (value: string) => string | undefined> = {
  fullName: checkName,
  email: checkEmail,
  phone: checkPhone,
  intent: checkIntent,
  purchaseTimeline: checkTimeline,
  preferredLocation: checkRequiredText("preferred location", LIMITS.location),
  budget: checkRequiredText("budget", LIMITS.budget),
  preferredViewingDate: checkViewingDate,
  preferredViewingTime: checkViewingTime,
  message: checkRequiredText("message", LIMITS.message),
};

export const checkChatField = (kind: EnquiryKind, field: ChatField, value: string) =>
  value.trim() === "" && isOptional(kind, field) ? undefined : CHECKS[field](value);

export function checkChatFields(kind: EnquiryKind, fields: ChatFields): ChatFieldErrors {
  const errors: ChatFieldErrors = {};
  for (const field of FIELDS_OF[kind]) {
    const message = checkChatField(kind, field, fields[field] ?? "");
    if (message) errors[field] = message;
  }
  return errors;
}

/** Idempotency keys: one per enquiry, reused when the same details are retried. */
export const IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{8,64}$/;
export const PROPERTY_ID = /^[A-Z]{2,10}-[0-9]{1,6}$/;
export const LEAD_REFERENCE = /^NOVA-[A-F0-9]{8,12}$/;

export const CONSENT_VERSION_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
export const CONVERSATION_ID = /^[A-Za-z0-9-]{1,64}$/;

/** What the browser sends to /api/leads for a chat enquiry. */
export type ChatSubmission = ChatFields & {
  kind: EnquiryKind;
  /** Required for a viewing; "" for a general request to talk to a person. */
  propertyId: string;
  /** The chat it came from, so Nova knows it was received. */
  conversationId?: string;
  consent: true;
  /** The statement the visitor was shown. */
  consentVersion: string;
  idempotencyKey: string;
};

export type LeadResult =
  | { status: "received"; reference: string; conversationId: string | null }
  | { error: LeadErrorCode };

/** After these, an enquiry may already have been saved without our knowing. */
export const isUnconfirmed = (error: LeadErrorCode) => error === "failed" || error === "in_progress";

export type LeadErrorCode =
  | "invalid" // the details didn't pass the server's checks
  | "in_progress" // the same enquiry is still being saved
  | "unavailable" // certainly not saved: the service is down or storage isn't ready
  | "failed"; // not confirmed: it may or may not have been saved
