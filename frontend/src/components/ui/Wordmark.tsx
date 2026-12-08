import Link from "next/link";

type WordmarkProps = {
  /** Visual size: header or footer. */
  size?: "sm" | "lg";
  /** "current" takes the colour of the surrounding text. */
  tone?: "ink" | "chalk" | "current";
};

/**
 * The NOVA PROPERTIES wordmark: widely tracked serif capitals, a short bronze
 * rule, and a small spaced sans line, side by side.
 */
export function Wordmark({ size = "sm", tone = "ink" }: WordmarkProps) {
  const color = tone === "ink" ? "text-ink" : tone === "chalk" ? "text-chalk" : "";
  const large = size === "lg";

  return (
    <Link
      href="/"
      aria-label="NOVA Properties, home"
      className={`inline-flex items-center leading-none ${color} ${large ? "gap-5" : "gap-3.5"}`}
    >
      {/* The negative margin cancels the tracking after the last letter. */}
      <span
        className={`-mr-[0.3em] font-display font-medium tracking-[0.3em] ${
          large ? "text-[2.75rem] sm:text-5xl" : "text-[1.375rem] lg:text-[1.5rem]"
        }`}
      >
        NOVA
      </span>
      <span aria-hidden="true" className={`w-px bg-bronze ${large ? "h-8" : "h-4"}`} />
      <span
        className={`font-sans font-medium uppercase ${
          large ? "text-[0.6875rem] tracking-[0.4em]" : "text-[0.5625rem] tracking-[0.38em]"
        }`}
      >
        Properties
      </span>
    </Link>
  );
}
