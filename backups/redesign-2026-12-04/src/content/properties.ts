/**
 * DEMONSTRATION CONTENT
 * ---------------------
 * Every property on this site is fictional. Names, locations, prices and
 * specifications are illustrative samples, not real listings or offers.
 * Photography is licensed from Unsplash and does not depict these
 * properties (see IMAGE_CREDITS.md at the project root).
 *
 * The facts come from the canonical catalogue (backend/data/properties.json,
 * read by src/lib/catalogue.ts), the same records Nova searches. This module
 * only shapes them for the site's components and adds presentation details
 * from ./property-media. Server-only, because the catalogue is read from disk.
 */

import { formatPrice, getCatalogueProperty } from "@/lib/catalogue";
import { featuredPropertyIds, propertyMedia } from "./property-media";

export type Availability = "For sale" | "Exclusive" | "Under offer";

export type SiteImage = {
  src: string;
  alt: string;
  width: number;
  height: number;
  blurDataURL: string;
  /**
   * Focal point as Tailwind object-position classes (per breakpoint if needed).
   * Must be literal class strings so Tailwind can detect them.
   */
  position: string;
};

export type DemoProperty = {
  slug: string;
  name: string;
  location: string;
  /** Sample price, display-formatted. Never a real asking price. */
  samplePrice: string;
  availability: Availability;
  bedrooms: number;
  bathrooms: number;
  areaSqm: number;
  image: SiteImage;
};

const AVAILABILITY: readonly string[] = ["For sale", "Exclusive", "Under offer"];

function toDemoProperty(id: string): DemoProperty {
  const p = getCatalogueProperty(id);
  const media = propertyMedia[id];
  if (!media) throw new Error(`No presentation media for property ${id}`);
  if (!p.availability || !AVAILABILITY.includes(p.availability)) {
    throw new Error(`Property ${id} has no website availability label`);
  }
  if (p.area_unit !== "sqm") {
    throw new Error(`Property ${id} area is in ${p.area_unit}, but the site shows m²`);
  }

  return {
    slug: p.slug,
    name: p.title,
    location: p.location,
    samplePrice: formatPrice(p.price, p.currency),
    availability: p.availability as Availability,
    bedrooms: p.bedrooms,
    bathrooms: p.bathrooms,
    areaSqm: p.area,
    image: {
      src: p.image.src,
      alt: p.image.alt,
      width: p.image.width,
      height: p.image.height,
      blurDataURL: media.blurDataURL,
      position: media.position,
    },
  };
}

export const properties: DemoProperty[] = featuredPropertyIds.map(toDemoProperty);

/** The property featured in the hero. */
export const featuredHero = properties[0];

/** Position of the hero property within the featured collection. */
export const featuredIndex = { current: 1, total: properties.length } as const;

export const formatSpecs = (p: DemoProperty) =>
  [`${p.bedrooms} bedrooms`, `${p.bathrooms} bathrooms`, `${p.areaSqm} m²`] as const;
