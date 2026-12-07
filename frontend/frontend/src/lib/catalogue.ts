/**
 * The canonical property catalogue, read from the backend's
 * `backend/data/properties.json`: the same file FastAPI and Nova search.
 * There is no second copy of these records in the frontend.
 *
 * Server-only: it reads the file with node:fs, so it can only be imported from
 * server components and server code (the build fails if a client component
 * imports it). A production build carries the catalogue as it was when built
 * (next.config.ts), so the running site, including the enquiry form's server
 * action, never needs the file. In development the file itself is read.
 *
 * Path: by default two folders above this Next.js app (the repository layout
 * nova-ai-chatbot/{backend,frontend/frontend}). A deployment that builds the
 * frontend on its own can point NOVA_CATALOGUE_PATH (server-only, not
 * NEXT_PUBLIC_) at a copy of the same file.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

export type CatalogueImage = {
  src: string;
  alt: string;
  width: number;
  height: number;
};

/** One canonical record. null means the catalogue does not record that fact. */
export type CatalogueProperty = {
  id: string;
  slug: string;
  title: string;
  transaction_type: "sale" | "rent" | null;
  property_type: string | null;
  country: string | null;
  city: string | null;
  location: string;
  price: number;
  currency: string;
  price_period?: string;
  bedrooms: number;
  bathrooms: number;
  area: number;
  area_unit: string;
  features: string[];
  description: string | null;
  status: string;
  /** The website's own availability label, where the record has one. */
  availability?: string;
  demo_listing: true;
  image: CatalogueImage;
};

const CATALOGUE_PATH =
  process.env.NOVA_CATALOGUE_PATH ??
  path.join(process.cwd(), "..", "..", "backend", "data", "properties.json");

function fail(message: string): never {
  throw new Error(`Property catalogue (${CATALOGUE_PATH}): ${message}`);
}

const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isTextOrNull = (v: unknown) => v === null || typeof v === "string";
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

function check(record: unknown, index: number): CatalogueProperty {
  if (!record || typeof record !== "object") fail(`record ${index} is not an object`);
  const r = record as Record<string, unknown>;
  const where = `record ${index} (${String(r.id)})`;

  for (const key of ["id", "slug", "title", "location", "currency", "area_unit", "status"]) {
    if (!isText(r[key])) fail(`${where}: "${key}" must be text`);
  }
  for (const key of ["property_type", "country", "city", "description"]) {
    if (!isTextOrNull(r[key])) fail(`${where}: "${key}" must be text or null`);
  }
  if (r.transaction_type !== null && r.transaction_type !== "sale" && r.transaction_type !== "rent") {
    fail(`${where}: "transaction_type" must be "sale", "rent" or null`);
  }
  for (const key of ["price", "bedrooms", "bathrooms", "area"]) {
    if (!isCount(r[key])) fail(`${where}: "${key}" must be a number`);
  }
  if (!Array.isArray(r.features) || !r.features.every((f) => typeof f === "string")) {
    fail(`${where}: "features" must be a list of text`);
  }
  if (r.demo_listing !== true) fail(`${where}: every listing must be marked demo_listing: true`);

  const image = r.image as Record<string, unknown> | undefined;
  if (!image || !isText(image.src) || !isText(image.alt) || !isCount(image.width) || !isCount(image.height)) {
    fail(`${where}: "image" needs src, alt, width and height`);
  }
  return r as unknown as CatalogueProperty;
}

function load(): CatalogueProperty[] {
  let raw: string;
  if (process.env.NODE_ENV === "production") {
    raw = process.env.CATALOGUE_AT_BUILD ?? "";
    if (!raw) fail("file not found when building. Set NOVA_CATALOGUE_PATH if the backend folder is elsewhere.");
  } else {
    try {
      // turbopackIgnore: the file lives outside this app; tracing a computed
      // path would pull in the whole project.
      raw = readFileSync(/*turbopackIgnore: true*/ CATALOGUE_PATH, "utf8");
    } catch {
      fail("file not found. Set NOVA_CATALOGUE_PATH if the backend folder is elsewhere.");
    }
  }
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) fail("must contain a JSON list");

  const records = parsed.map(check);
  for (const key of ["id", "slug"] as const) {
    if (new Set(records.map((r) => r[key])).size !== records.length) fail(`duplicate ${key}`);
  }
  return records;
}

/** Every record, in catalogue order. Read once per server process. */
export const catalogue: readonly CatalogueProperty[] = load();

export function getCatalogueProperty(id: string): CatalogueProperty {
  const found = catalogue.find((p) => p.id === id);
  if (!found) fail(`no property with id ${id}`);
  return found;
}

/** Re-exported so server code can keep importing it from here. */
export { formatPrice } from "./price";
