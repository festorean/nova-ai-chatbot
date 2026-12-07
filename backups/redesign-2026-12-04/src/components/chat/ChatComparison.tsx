import Image from "next/image";
import type { ReactNode } from "react";
import type { ChatComparison, ChatComparisonProperty, ComparisonMetric, ComparisonReason } from "@/lib/chat";
import { formatArea, formatListingPrice, transactionLabel } from "./listing-format";

/**
 * The listings Nova compared, side by side under its reply: one column per
 * listing, one row per specification, so the same fact lines up across.
 *
 * Every value comes from the catalogue via the backend, and so does every
 * "Lowest" / "Most" / "Largest" mark: the backend computes them in Python and
 * gives none where values can't be compared (different currencies, a sale
 * against a rent, different area units). The browser never works one out.
 *
 * Structure: an ARIA table built from CSS grids. Each specification is ONE row
 * holding its label (the row header, shown full width above the values) and
 * one cell per listing, so screen readers, copied text and the screen all keep
 * a label with its values. Every row uses the same equal-width columns.
 */

// Literal classes so Tailwind can see them; the backend compares 2 to 4 listings.
const COLUMNS: Record<number, string> = { 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4" };

export function ChatComparisonTable({ comparison, messageId }: { comparison: ChatComparison; messageId: number }) {
  const { properties } = comparison;
  const n = properties.length;
  const grid = `grid ${COLUMNS[n] ?? "grid-cols-2"} gap-x-3`;
  const showAvailability = properties.some((p) => p.availability);
  const captionId = `nova-compare-${messageId}`;

  const rows: { label: string; cell: (p: ChatComparisonProperty) => ReactNode; note?: string | null }[] = [
    {
      label: "Sample price",
      cell: (p) => (
        <Value mark={winner(comparison.price, p.id, "lowest", "Lowest")}>
          {formatListingPrice(p.price, p.currency, p.pricePeriod)}
        </Value>
      ),
      note: reasonNote(comparison.price),
    },
    {
      label: "Bedrooms",
      cell: (p) => <Value mark={winner(comparison.bedrooms, p.id, "highest", "Most")}>{p.bedrooms}</Value>,
    },
    {
      label: "Bathrooms",
      cell: (p) => <Value mark={winner(comparison.bathrooms, p.id, "highest", "Most")}>{p.bathrooms}</Value>,
    },
    {
      label: "Area",
      cell: (p) => (
        <Value mark={winner(comparison.area, p.id, "highest", "Largest")}>{formatArea(p.area, p.areaUnit)}</Value>
      ),
      note: reasonNote(comparison.area),
    },
    { label: "Sale or rent", cell: (p) => <Value>{transactionLabel(p.transactionType)}</Value> },
    { label: "Property type", cell: (p) => <Value>{p.propertyType && capitalise(p.propertyType)}</Value> },
    ...(showAvailability
      ? [{ label: "Availability", cell: (p: ChatComparisonProperty) => <Value>{p.availability}</Value> }]
      : []),
    {
      label: "Features",
      cell: (p) =>
        p.features.length > 0 ? (
          // The same sand dash marker as lists in Nova's replies.
          <ul className="flex flex-col gap-1.5">
            {p.features.map((f) => (
              <li key={f} className="flex gap-2">
                <span aria-hidden="true" className="mt-[0.7em] h-px w-1.5 shrink-0 bg-sand" />
                <span className="min-w-0">{f}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Value>{null}</Value>
        ),
    },
  ];

  const names = properties.map((p) => p.title);
  const caption = `Comparison of ${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

  return (
    <div className="mt-5">
      <div role="table" aria-labelledby={captionId} aria-colcount={n} className="text-left">
        <span id={captionId} className="sr-only">
          {caption}
        </span>

        <div role="rowgroup">
          <div role="row" className={`${grid} pb-3`}>
            {properties.map((p) => (
              // Named by the listing, not by its photo's description.
              <div key={p.id} role="columnheader" aria-label={p.title} className="min-w-0">
                {/* A fixed height, so names line up across columns. */}
                <div className="relative h-20 w-full overflow-hidden bg-stone sm:h-24">
                  {p.image && (
                    <Image src={p.image.src} alt={p.image.alt} fill sizes="120px" className="object-cover" />
                  )}
                </div>
                <p className="eyebrow mt-2.5 break-words text-[0.5625rem] text-muted">{p.location}</p>
                <p className="mt-1 break-words font-display text-[1rem] font-semibold leading-tight text-forest">
                  {p.title}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div role="rowgroup">
          {rows.map((row) => (
            <div key={row.label} role="row" className={`${grid} gap-y-1.5 border-t border-rule pb-3 pt-3`}>
              <span role="rowheader" className="eyebrow col-span-full text-[0.5625rem] text-muted">
                {row.label}
              </span>
              {properties.map((p) => (
                <div
                  key={p.id}
                  role="cell"
                  className="min-w-0 break-words text-[0.8125rem] leading-snug text-ink"
                >
                  {row.cell(p)}
                </div>
              ))}
              {row.note && (
                // A full-width cell in the same row, so the note stays with its values.
                <span role="cell" aria-colspan={n} className="col-span-full pt-1 text-[0.75rem] leading-snug text-muted">
                  {row.note}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
      <p className="border-t border-rule pt-3 text-[0.75rem] leading-snug text-muted">
        Fictional demonstration listings. Prices are samples, each in the listing’s own currency.
      </p>
    </div>
  );
}

/**
 * A value, "Not specified" when the catalogue doesn't record it, and the
 * backend's mark as a small label set apart from the value (a real space
 * between them, so copied or spoken text reads "4 Most", not "4Most").
 */
function Value({ children, mark }: { children: ReactNode; mark?: string | null }) {
  if (children === null || children === undefined || children === "") {
    return <span className="text-muted">Not specified</span>;
  }
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>{children}</span>
      {mark && (
        <>
          {" "}
          <span className="eyebrow bg-stone px-1.5 py-0.5 text-[0.5625rem] leading-none text-forest">{mark}</span>
        </>
      )}
    </span>
  );
}

/** The mark for this listing, only where the backend named it and not every listing ties. */
function winner(metric: ComparisonMetric, id: string, side: "highest" | "lowest", mark: string) {
  return metric.comparable && !metric.allEqual && metric[side].includes(id) ? mark : null;
}

const REASON_COPY: Record<Exclude<ComparisonReason, "missing_values">, (m: { currencies: string[] }) => string> = {
  different_currencies: (m) =>
    `These prices are in different currencies${m.currencies.length ? ` (${m.currencies.join(", ")})` : ""}, so they can’t be compared directly without an exchange rate. None is applied.`,
  different_price_periods: () => "Sale prices and rents aren’t directly comparable.",
  different_units: () => "These areas are measured in different units, so they aren’t directly comparable.",
};

function reasonNote(metric: ComparisonMetric): string | null {
  if (metric.comparable || metric.reason === "missing_values") return null;
  return REASON_COPY[metric.reason](metric);
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
