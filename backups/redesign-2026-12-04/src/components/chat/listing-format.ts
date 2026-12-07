/**
 * Wording shared by the chat's property cards and comparison table, so a
 * listing reads the same in both. Values come from the catalogue; these only
 * turn them into words.
 */
import { formatPrice } from "@/lib/price";

const TRANSACTION_LABEL: Record<string, string> = { sale: "For sale", rent: "To rent" };
const AREA_UNIT: Record<string, string> = { sqm: "m²", sqft: "sq ft" };

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "For sale" / "To rent", or null when the catalogue doesn't record it. */
export const transactionLabel = (type: string | null) => (type ? TRANSACTION_LABEL[type] ?? null : null);

/** "420 m²", or null when the area or its unit isn't recorded. */
export const formatArea = (area: number | null, unit: string | null) =>
  area !== null && unit ? `${area.toLocaleString("en-GB")} ${AREA_UNIT[unit] ?? unit}` : null;

/**
 * The price in the listing's own currency, with the period for rentals.
 * Intl joins a currency code and the amount with a non-breaking space
 * ("AED 4,800,000"); an ordinary one lets a narrow column wrap between them
 * instead of inside the number.
 */
export const formatListingPrice = (price: number, currency: string, period: string | null) =>
  `${formatPrice(price, currency).replace(/ /g, " ")}${period ? ` per ${period}` : ""}`;
