/**
 * Enquiry form rules, shared by the client (instant feedback) and the
 * server action (authoritative check). Plain module: safe to import anywhere.
 *
 * Name, email and phone use the same checks as the chat's viewing requests
 * (./leads), and the same consent statement. The listings offered come from
 * the canonical catalogue (passed in by the server), never a copy here.
 */

import { checkEmail, checkIntent, checkName, checkPhone, checkTimeline, LIMITS } from "./leads";

export type InterestOption = { value: string; label: string };
export type InterestGroup = { label: string; options: readonly InterestOption[] };

/** Interests that aren't a specific listing. */
export const generalInterestGroups: readonly InterestGroup[] = [
  {
    label: "General",
    options: [
      { value: "buying", label: "Finding my next home" },
      { value: "selling", label: "Selling a property" },
    ],
  },
  {
    label: "A kind of place",
    options: [
      { value: "coastal", label: "Coastal escapes" },
      { value: "city", label: "City residences" },
      { value: "country", label: "Country retreats" },
    ],
  },
];

export const LISTING_GROUP_LABEL = "A demonstration listing";

/** Every interest group, with the listings (slug + title) from the catalogue. */
export const interestGroupsWith = (listings: readonly InterestOption[]): readonly InterestGroup[] => [
  ...generalInterestGroups,
  { label: LISTING_GROUP_LABEL, options: listings },
];

export const findInterest = (value: string, listings: readonly InterestOption[]) =>
  interestGroupsWith(listings)
    .flatMap((g) => g.options)
    .find((o) => o.value === value);

export type EnquiryField = "name" | "email" | "phone" | "interest" | "budget" | "intent" | "timeline" | "message" | "consent";
export type EnquiryValues = Record<EnquiryField, string>;
export type EnquiryErrors = Partial<Record<EnquiryField, string>>;

export const MESSAGE_MAX = 1000;

/** Returns a message for one field, or undefined when it is fine. */
export function validateField(
  field: EnquiryField,
  raw: string,
  listings: readonly InterestOption[],
): string | undefined {
  const value = raw.trim();
  switch (field) {
    case "name":
      return checkName(value);
    case "email":
      return checkEmail(value);
    case "phone":
      return checkPhone(value);
    case "interest":
      if (!findInterest(value, listings)) return "Please choose what you’re interested in.";
      return;
    case "budget":
      if (value.length > LIMITS.budget) return `Please keep your budget to ${LIMITS.budget} characters or fewer.`;
      return;
    case "timeline":
      return value ? checkTimeline(value) : undefined;
    case "intent":
      return value ? checkIntent(value) : undefined;
    case "message":
      if (value.length > MESSAGE_MAX)
        return `Please keep your message under ${MESSAGE_MAX.toLocaleString("en-GB")} characters.`;
      return;
    case "consent":
      if (value !== "on") return "Please tick the box to agree before you send your enquiry.";
      return;
  }
}

export const fieldOrder: EnquiryField[] = ["name", "email", "phone", "budget", "interest", "intent", "timeline", "message", "consent"];

export function validateAll(values: EnquiryValues, listings: readonly InterestOption[]): EnquiryErrors {
  const errors: EnquiryErrors = {};
  for (const field of fieldOrder) {
    const message = validateField(field, values[field], listings);
    if (message) errors[field] = message;
  }
  return errors;
}

export type EnquiryState =
  | { status: "idle"; values: EnquiryValues }
  // maybeSaved: an earlier attempt ended without confirmation, so never say
  // "nothing was saved" from then on.
  | { status: "invalid"; values: EnquiryValues; errors: EnquiryErrors; maybeSaved?: boolean }
  // Only after the backend confirmed the lead was saved.
  | { status: "received"; firstName: string; reference: string }
  | { status: "failed"; values: EnquiryValues; message: string; maybeSaved: boolean };

/** Shown when sending ended without any answer from the server. */
export const UNCONFIRMED_MESSAGE =
  "We couldn’t confirm that your enquiry was saved. Please try again: it won’t be recorded twice.";

export const emptyValues: EnquiryValues = {
  name: "",
  email: "",
  phone: "",
  interest: "buying",
  budget: "",
  intent: "",
  timeline: "",
  message: "",
  consent: "",
};
