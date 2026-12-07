type ArrowIconProps = {
  className?: string;
  direction?: "up-right" | "right";
};

/** Thin 1px arrow used on links and buttons. Decorative: hidden from assistive tech. */
export function ArrowIcon({ className = "size-4", direction = "up-right" }: ArrowIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="square"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {direction === "up-right" ? (
        <path d="M4 12 12 4M5.5 4H12v6.5" />
      ) : (
        <path d="M2 8h12M9.5 3.5 14 8l-4.5 4.5" />
      )}
    </svg>
  );
}
