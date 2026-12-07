export type NavItem = { label: string; href: string };

// Absolute, so they also work from the privacy notice. Every section of the
// home page keeps a link: Discover is the collection, Journal the places.
export const primaryNav: NavItem[] = [
  { label: "Discover", href: "/#properties" },
  { label: "Our Story", href: "/#story" },
  { label: "Journal", href: "/#discover" },
  { label: "Contact", href: "/#enquiry" },
];

export const enquiryHref = "/#enquiry";
export const enquiryLabel = "Enquire";
export const privacyHref = "/privacy";

/**
 * Contact details for the demonstration brand. The `.example` domain is
 * reserved (RFC 2606) and never resolves, so no real company's inbox is used.
 */
export const contactEmail = "hello@novaproperties.example";

// The same destinations and names as the header.
export const footerNav: NavItem[] = primaryNav;

/** No live accounts or cookie policy exist for this demonstration brand. */
export const placeholderLinks = {
  social: ["Instagram", "LinkedIn"],
  legal: ["Cookies"],
} as const;

/** Static so the page can be fully prerendered (no request-time Date). */
export const copyrightYear = 2026;
