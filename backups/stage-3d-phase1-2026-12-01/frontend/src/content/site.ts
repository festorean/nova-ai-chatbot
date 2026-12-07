export type NavItem = { label: string; href: string };

// Absolute, so they also work from the privacy notice.
export const primaryNav: NavItem[] = [
  { label: "Properties", href: "/#properties" },
  { label: "About", href: "/#story" },
  { label: "Journal", href: "/#discover" },
  { label: "Contact", href: "/#enquiry" },
];

export const enquiryHref = "/#enquiry";
export const privacyHref = "/privacy";

/**
 * Contact details for the demonstration brand. The `.example` domain is
 * reserved (RFC 2606) and never resolves, so no real company's inbox is used.
 */
export const contactEmail = "hello@novaproperties.example";

export const footerNav: NavItem[] = [
  { label: "Properties", href: "/#properties" },
  { label: "Our story", href: "/#story" },
  { label: "Discover", href: "/#discover" },
  { label: "Contact", href: "/#enquiry" },
];

/** No live accounts or cookie policy exist for this demonstration brand. */
export const placeholderLinks = {
  social: ["Instagram", "LinkedIn"],
  legal: ["Cookies"],
} as const;

/** Static so the page can be fully prerendered (no request-time Date). */
export const copyrightYear = 2026;
