import { blur } from "./image-placeholders";
import type { SiteImage } from "./properties";

export type DiscoveryCategory = {
  slug: "coastal" | "city" | "country";
  title: string;
  /** Mood line shown with the photograph. Makes no claim about where it was taken. */
  caption: string;
  image: SiteImage;
};

export const discoveryCategories: DiscoveryCategory[] = [
  {
    slug: "coastal",
    title: "Coastal escapes",
    caption: "A slower rhythm, set by the tide.",
    image: {
      src: "/images/coastal-dunes.jpg",
      alt: "A weathered wooden boardwalk winding through grass-covered dunes towards a low evening sun.",
      width: 2400,
      height: 1601,
      blurDataURL: blur.coastalDunes,
      position: "object-[62%_55%]",
    },
  },
  {
    slug: "city",
    title: "City residences",
    caption: "Grand façades. Quiet rooms behind them.",
    image: {
      src: "/images/city-haussmann.jpg",
      alt: "The upper floors of a Haussmann-style apartment building, its iron balconies and mansard roof warmed by golden-hour light.",
      width: 2400,
      height: 1600,
      blurDataURL: blur.cityHaussmann,
      position: "object-[70%_50%]",
    },
  },
  {
    slug: "country",
    title: "Country retreats",
    caption: "Stone, garden, and room to breathe.",
    image: {
      src: "/images/country-terraces.jpg",
      alt: "Terraced gardens of dry-stone walls and pale plaster, planted with olive trees and low Mediterranean shrubs.",
      width: 2400,
      height: 3000,
      blurDataURL: blur.countryTerraces,
      position: "object-[50%_40%]",
    },
  },
];
