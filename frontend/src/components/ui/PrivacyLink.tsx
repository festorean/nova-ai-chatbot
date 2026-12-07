import { privacyHref } from "@/content/site";

/** Opens the privacy notice in a new tab, so a half-filled form or chat is kept. */
export function PrivacyLink() {
  return (
    <a
      href={privacyHref}
      target="_blank"
      rel="noopener"
      className="underline underline-offset-4 transition-colors hover:text-ink"
    >
      Privacy notice<span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
