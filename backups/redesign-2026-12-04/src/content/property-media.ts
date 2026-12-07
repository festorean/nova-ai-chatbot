/**
 * Website presentation for catalogue properties, keyed by canonical property
 * id. Only rendering details live here: blur placeholders and focal points.
 * Every fact about a property (name, place, price, specifications, the
 * image file and its alt text and size) comes from the canonical catalogue
 * (src/lib/catalogue.ts), so nothing here can contradict it.
 */

import { blur } from "./image-placeholders";

export type PropertyMedia = {
  blurDataURL: string;
  /**
   * Focal point as Tailwind object-position classes (per breakpoint if needed).
   * Must be literal class strings so Tailwind can detect them.
   */
  position: string;
};

export const propertyMedia: Record<string, PropertyMedia> = {
  "NOVA-005": {
    blurDataURL: blur.heroSolHouse,
    position: "object-[58%_50%] sm:object-[50%_50%] lg:object-[50%_58%]",
  },
  "NOVA-006": {
    blurDataURL: blur.belgraviaResidence,
    position: "object-[50%_60%]",
  },
  "NOVA-007": {
    blurDataURL: blur.casaDaLuz,
    position: "object-[50%_32%]",
  },
  "NOVA-001": { blurDataURL: blur.meridianVilla, position: "object-center" },
  "NOVA-002": { blurDataURL: blur.solsticeResidence, position: "object-center" },
  "NOVA-003": { blurDataURL: blur.palmCourtyard, position: "object-center" },
  "NOVA-004": { blurDataURL: blur.atelierResidence, position: "object-center" },
};

/** The homes the homepage features, in order (the first is the hero). */
export const featuredPropertyIds = ["NOVA-005", "NOVA-006", "NOVA-007"] as const;
