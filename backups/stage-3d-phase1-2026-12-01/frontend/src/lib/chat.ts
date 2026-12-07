/**
 * Shared contract between the chat panel and the /api/chat proxy.
 * Safe to import on the client: contains no secrets or server URLs.
 */

import { emptyViewingFields, LIMITS, type ViewingFields } from "./leads";

export type ChatRole = "user" | "assistant";

export type ChatTurn = {
  role: ChatRole;
  text: string;
};

export type ChatRequestBody = {
  message: string;
  /**
   * The id the previous reply returned. Omit it to start a new conversation.
   * The backend keeps the conversation history; the browser only keeps the id.
   */
  conversationId?: string;
};

export type ChatResponseBody =
  | {
      reply: string;
      conversationId: string;
      properties: ChatPropertyCard[];
      comparison: ChatComparison | null;
      viewingRequest: ViewingDraft | null;
    }
  | { error: ChatErrorCode };

/**
 * A listing Nova's reply names, as the backend built it from the canonical
 * catalogue (never from the model's text). null means the catalogue does not
 * record that fact, and the card leaves it out.
 */
export type ChatPropertyCard = {
  id: string;
  slug: string;
  title: string;
  location: string;
  transactionType: "sale" | "rent" | null;
  price: number;
  currency: string;
  pricePeriod: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  area: number | null;
  areaUnit: string | null;
  availability: string | null;
  image: { src: string; alt: string; width: number; height: number } | null;
};

/** Most cards shown under one reply (the backend sends at most this many). */
export const CHAT_CARDS_MAX = 6;

const TEXT_MAX = 200;
// Only the site's own photographs: a card can never load an outside URL.
const IMAGE_SRC = /^\/images\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:jpe?g|png|webp|avif)$/;

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" && v.length <= TEXT_MAX ? v.trim() : null;
const count = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

/** One card from the backend, checked; null if it can't be shown whole. */
export function parseCard(raw: unknown): ChatPropertyCard | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;

  const id = text(r.id);
  const slug = text(r.slug);
  const title = text(r.title);
  const location = text(r.location);
  const price = count(r.price);
  const currency = typeof r.currency === "string" && /^[A-Z]{3}$/.test(r.currency) ? r.currency : null;
  // Every listing on this site is a demonstration listing; anything else is not shown.
  if (!id || !slug || !title || !location || price === null || !currency || r.demo_listing !== true) return null;

  const img = r.image as Record<string, unknown> | null | undefined;
  const src = img && typeof img.src === "string" && IMAGE_SRC.test(img.src) ? img.src : null;
  const alt = img ? text(img.alt) : null;
  const width = img ? count(img.width) : null;
  const height = img ? count(img.height) : null;

  return {
    id,
    slug,
    title,
    location,
    transactionType: r.transaction_type === "sale" || r.transaction_type === "rent" ? r.transaction_type : null,
    price,
    currency,
    pricePeriod: text(r.price_period),
    bedrooms: count(r.bedrooms),
    bathrooms: count(r.bathrooms),
    area: count(r.area),
    areaUnit: text(r.area_unit),
    availability: text(r.availability),
    image: src && alt && width && height ? { src, alt, width, height } : null,
  };
}

/**
 * The backend's `properties` field, checked and reshaped for the browser.
 * A malformed card is dropped rather than shown half-filled; a malformed
 * image only loses the photo. Anything that isn't a list gives no cards.
 */
export function parseChatCards(value: unknown): ChatPropertyCard[] {
  if (!Array.isArray(value)) return [];
  const cards: ChatPropertyCard[] = [];
  for (const raw of value) {
    if (cards.length === CHAT_CARDS_MAX) break;
    const card = parseCard(raw);
    if (card && !cards.some((c) => c.id === card.id)) cards.push(card);
  }
  return cards;
}

/* ---------- Comparisons (Stage 3B) ---------- */

/** Why the backend declared no winner for a value. */
export type ComparisonReason =
  | "different_currencies" // never converted: no exchange rate is used
  | "different_price_periods" // a sale price against a rent
  | "different_units" // areas in different units
  | "missing_values"; // fewer than two listings record it

export type ComparisonMetric =
  | { comparable: true; highest: string[]; lowest: string[]; allEqual: boolean }
  | { comparable: false; reason: ComparisonReason; currencies: string[] };

export type ChatComparisonProperty = ChatPropertyCard & {
  propertyType: string | null;
  features: string[];
};

/**
 * Listings Nova compared, with the winners the backend computed in Python.
 * The browser never works out a winner itself.
 */
export type ChatComparison = {
  properties: ChatComparisonProperty[];
  price: ComparisonMetric;
  bedrooms: ComparisonMetric;
  bathrooms: ComparisonMetric;
  area: ComparisonMetric;
};

/** Most listings in one comparison (the backend compares at most this many). */
export const CHAT_COMPARE_MAX = 4;
const FEATURES_MAX = 12;
const REASONS: readonly string[] = [
  "different_currencies",
  "different_price_periods",
  "different_units",
  "missing_values",
];

function parseMetric(value: unknown, ids: Set<string>): ComparisonMetric {
  const m = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const pick = (v: unknown) =>
    Array.isArray(v) ? v.filter((id): id is string => typeof id === "string" && ids.has(id)) : [];
  if (m.comparable === true) {
    const highest = pick(m.highest);
    const lowest = pick(m.lowest);
    if (highest.length && lowest.length) {
      return { comparable: true, highest, lowest, allEqual: m.all_equal === true };
    }
  }
  const reason = typeof m.reason === "string" && REASONS.includes(m.reason) ? m.reason : "missing_values";
  const currencies = Array.isArray(m.currencies)
    ? m.currencies.filter((c): c is string => typeof c === "string" && /^[A-Z]{3}$/.test(c))
    : [];
  return { comparable: false, reason: reason as ComparisonReason, currencies };
}

/**
 * The backend's `comparison` field, checked. Fewer than two whole listings
 * means no comparison is shown; winner ids not among the listings are dropped.
 */
export function parseChatComparison(value: unknown): ChatComparison | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.properties)) return null;

  const properties: ChatComparisonProperty[] = [];
  for (const raw of v.properties) {
    if (properties.length === CHAT_COMPARE_MAX) break;
    const card = parseCard(raw);
    if (!card || properties.some((p) => p.id === card.id)) continue;
    const r = raw as Record<string, unknown>;
    const features = Array.isArray(r.features)
      ? r.features.map(text).filter((f): f is string => f !== null).slice(0, FEATURES_MAX)
      : [];
    properties.push({ ...card, propertyType: text(r.property_type), features });
  }
  if (properties.length < 2) return null;

  const ids = new Set(properties.map((p) => p.id));
  return {
    properties,
    price: parseMetric(v.price, ids),
    bedrooms: parseMetric(v.bedrooms, ids),
    bathrooms: parseMetric(v.bathrooms, ids),
    area: parseMetric(v.area, ids),
  };
}

/* ---------- Viewing requests (Stage 3C) ---------- */

/**
 * A viewing request Nova prepared: the listing (from the catalogue) and the
 * details the visitor gave, to pre-fill the review form. It carries no
 * consent: only the visitor can give that, in the form.
 */
export type ViewingDraft = { property: ChatPropertyCard; fields: ViewingFields };

const DRAFT_FIELDS: Record<keyof ViewingFields, [string, number]> = {
  fullName: ["full_name", LIMITS.name],
  email: ["email", LIMITS.email],
  phone: ["phone", LIMITS.phone],
  preferredLocation: ["preferred_location", LIMITS.location],
  budget: ["budget", LIMITS.budget],
  purchaseTimeline: ["purchase_timeline", LIMITS.timeline],
  preferredViewingDate: ["preferred_viewing_date", 10],
  preferredViewingTime: ["preferred_viewing_time", 5],
};

/** The backend's `viewing_request` field, checked. Odd values are left blank for the visitor to fill. */
export function parseViewingDraft(value: unknown): ViewingDraft | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const property = parseCard(v.property);
  if (!property) return null;
  const raw = (v.fields && typeof v.fields === "object" ? v.fields : {}) as Record<string, unknown>;
  const fields: ViewingFields = { ...emptyViewingFields };
  for (const [name, [key, max]] of Object.entries(DRAFT_FIELDS) as [keyof ViewingFields, [string, number]][]) {
    const item = raw[key];
    if (typeof item === "string" && item.trim().length <= max) fields[name] = item.trim();
  }
  return { property, fields };
}

export type ChatErrorCode =
  | "invalid" // the request couldn't be used (e.g. empty or too long)
  | "unavailable" // the assistant service couldn't be reached
  | "timeout" // the assistant took too long
  | "busy" // too many messages in a short time
  | "failed"; // the assistant service returned an error

/** Longest message a visitor can send. */
export const CHAT_MESSAGE_MAX = 1000;
/** Longest conversation id accepted (the backend issues UUIDs). */
export const CHAT_CONVERSATION_ID_MAX = 64;
