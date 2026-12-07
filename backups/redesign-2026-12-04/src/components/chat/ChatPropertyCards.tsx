import Image from "next/image";
import type { ChatPropertyCard } from "@/lib/chat";
import { ArrowIcon } from "@/components/ui/ArrowIcon";
import { formatArea, formatListingPrice, plural, transactionLabel } from "./listing-format";

/**
 * The listings a Nova reply names, shown under the reply. Every value comes
 * from the canonical catalogue via the backend, never from the model's text;
 * a fact the catalogue doesn't record is left out rather than filled in.
 */
export function ChatPropertyCards({
  cards,
  messageId,
  onRequestViewing,
}: {
  cards: ChatPropertyCard[];
  messageId: number;
  /** Opens a viewing-request form for this listing (nothing is sent yet). */
  onRequestViewing?: (card: ChatPropertyCard) => void;
}) {
  if (cards.length === 0) return null;
  return (
    <ul aria-label="Listings in this reply" className="mt-5 border-b border-rule">
      {cards.map((card) => (
        <li key={card.id} className="border-t border-rule py-3.5">
          <PropertyRow
            card={card}
            headingId={`nova-card-${messageId}-${card.id}`}
            onRequestViewing={onRequestViewing}
          />
        </li>
      ))}
    </ul>
  );
}

function PropertyRow({
  card,
  headingId,
  onRequestViewing,
}: {
  card: ChatPropertyCard;
  headingId: string;
  onRequestViewing?: (card: ChatPropertyCard) => void;
}) {
  const label = card.availability ?? transactionLabel(card.transactionType);
  const specs = [
    card.bedrooms !== null && plural(card.bedrooms, "bedroom"),
    card.bathrooms !== null && plural(card.bathrooms, "bathroom"),
    formatArea(card.area, card.areaUnit),
  ].filter((s): s is string => Boolean(s));

  return (
    <article aria-labelledby={headingId} className="flex gap-4">
      <div className="relative aspect-[4/5] w-[5.5rem] shrink-0 overflow-hidden bg-stone">
        {card.image && (
          <Image
            src={card.image.src}
            alt={card.image.alt}
            fill
            sizes="88px"
            className="object-cover"
          />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="eyebrow text-[0.5625rem] text-muted">{card.location}</p>
        <h3
          id={headingId}
          className="mt-1.5 font-display text-[1.25rem] font-semibold leading-tight text-forest"
        >
          {card.title}
        </h3>
        <p className="mt-2 flex flex-wrap items-baseline gap-x-2.5 text-[0.875rem] text-ink">
          <span>{formatListingPrice(card.price, card.currency, card.pricePeriod)}</span>
          <span className="eyebrow text-[0.5625rem] text-muted">Sample price</span>
        </p>
        {specs.length > 0 && (
          <ul className="mt-1.5 flex flex-wrap gap-x-2 text-[0.75rem] text-muted">
            {specs.map((spec, i) => (
              <li key={spec} className="flex gap-2">
                {i > 0 && <span aria-hidden="true">/</span>}
                {spec}
              </li>
            ))}
          </ul>
        )}
        {label && <p className="eyebrow mt-2 text-[0.5625rem] text-forest">{label}</p>}
        {onRequestViewing && (
          <button
            type="button"
            onClick={() => onRequestViewing(card)}
            aria-describedby={headingId}
            className="group mt-3 inline-flex items-center gap-2 border-b border-forest pb-0.5 text-[0.8125rem] text-ink"
          >
            Request a viewing
            <ArrowIcon direction="right" className="size-3 transition-transform duration-500 ease-editorial group-hover:translate-x-0.5" />
          </button>
        )}
      </div>
    </article>
  );
}
