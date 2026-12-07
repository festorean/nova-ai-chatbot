/**
 * DEMONSTRATION CONTENT
 * ---------------------
 * Every property on this site is fictional. Names, locations, prices and
 * specifications are illustrative samples, not real listings or offers.
 * Photography is licensed from Unsplash and does not depict these
 * properties (see IMAGE_CREDITS.md at the project root).
 */

import { blur } from "./image-placeholders";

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

const solHouseImage = {
  src: "/images/hero-sol-house.jpg",
  alt: "A single-storey house with floor-to-ceiling glass walls opening onto a stone terrace and a long reflecting pool, under a deep cantilevered roof.",
  width: 2800,
  height: 1867,
  blurDataURL: blur.heroSolHouse,
};

export const properties: DemoProperty[] = [
  {
    slug: "the-sol-house",
    name: "The Sol House",
    location: "Son Vida, Mallorca",
    samplePrice: "€4,850,000",
    availability: "For sale",
    bedrooms: 4,
    bathrooms: 5,
    areaSqm: 420,
    image: {
      ...solHouseImage,
      position: "object-[58%_50%] sm:object-[50%_50%] lg:object-[50%_58%]",
    },
  },
  {
    slug: "the-belgravia-residence",
    name: "The Belgravia Residence",
    location: "Belgravia, London",
    samplePrice: "£7,250,000",
    availability: "Exclusive",
    bedrooms: 5,
    bathrooms: 4,
    areaSqm: 365,
    image: {
      src: "/images/belgravia-residence.jpg",
      alt: "The pale rendered façade of a three-storey Georgian townhouse with tall sash windows, a pedimented front door and black iron railings.",
      width: 2400,
      height: 3620,
      blurDataURL: blur.belgraviaResidence,
      position: "object-[50%_60%]",
    },
  },
  {
    slug: "casa-da-luz",
    name: "Casa da Luz",
    location: "Comporta, Portugal",
    samplePrice: "€3,950,000",
    availability: "For sale",
    bedrooms: 4,
    bathrooms: 4,
    areaSqm: 310,
    image: {
      src: "/images/casa-da-luz.jpg",
      alt: "Low evening sun across a stone-walled house, two canvas deckchairs on the terrace and stepping stones crossing the lawn.",
      width: 2400,
      height: 3600,
      blurDataURL: blur.casaDaLuz,
      position: "object-[50%_32%]",
    },
  },
];

/** The property featured in the hero. */
export const featuredHero = properties[0];

/** Position of the hero property within the featured collection. */
export const featuredIndex = { current: 1, total: properties.length } as const;

export const formatSpecs = (p: DemoProperty) =>
  [`${p.bedrooms} bedrooms`, `${p.bathrooms} bathrooms`, `${p.areaSqm} m²`] as const;
