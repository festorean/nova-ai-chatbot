import Link from "next/link";

type WordmarkProps = {
  /** Visual size: header or footer. */
  size?: "sm" | "lg";
  tone?: "forest" | "ivory";
};

/** The NOVA PROPERTIES wordmark: tracked serif caps over a small spaced sans subline. */
export function Wordmark({ size = "sm", tone = "forest" }: WordmarkProps) {
  const color = tone === "forest" ? "text-forest" : "text-ivory";
  const main =
    size === "sm"
      ? "text-[1.75rem] lg:text-[1.875rem] tracking-[0.1em]"
      : "text-6xl tracking-[0.1em]";

  return (
    <Link
      href="/"
      aria-label="NOVA Properties, home"
      className={`inline-flex flex-col leading-none ${color}`}
    >
      <span className={`font-display font-medium ${main}`}>NOVA</span>
      <span className="mt-1.5 pl-[0.1em] font-sans text-[0.5625rem] tracking-[0.42em] uppercase">
        Properties
      </span>
    </Link>
  );
}
