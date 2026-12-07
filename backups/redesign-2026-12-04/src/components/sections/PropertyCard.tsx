import Image from "next/image";
import { formatSpecs, type DemoProperty } from "@/content/properties";
import { ArrowIcon } from "@/components/ui/ArrowIcon";

type PropertyCardProps = {
  property: DemoProperty;
  /** Grid placement and vertical offset for this card. */
  className?: string;
  /** Aspect ratio classes for the photograph (vary per card). */
  aspect: string;
  sizes: string;
};

export function PropertyCard({ property, className = "", aspect, sizes }: PropertyCardProps) {
  const headingId = `property-${property.slug}`;

  return (
    <article aria-labelledby={headingId} className={`group relative ${className}`}>
      <div
        data-animate="image"
        className={`relative overflow-hidden bg-stone ${aspect}`}
      >
        <div data-animate-inner className="absolute inset-0">
          <Image
            src={property.image.src}
            alt={property.image.alt}
            fill
            sizes={sizes}
            placeholder="blur"
            blurDataURL={property.image.blurDataURL}
            className={`object-cover transition-transform duration-[1600ms] ease-editorial motion-safe:group-hover:scale-[1.04] ${property.image.position}`}
          />
        </div>
        <span className="eyebrow absolute left-4 top-4 bg-ivory px-3 py-1.5 text-[0.625rem] text-ink">
          {property.availability}
        </span>
      </div>

      <div data-animate="fade" className="relative pt-5">
        <div className="flex items-start justify-between gap-6">
          <div>
            <p className="eyebrow text-[0.625rem] text-muted">{property.location}</p>
            <h3
              id={headingId}
              className="mt-2 font-display text-title font-semibold text-forest"
            >
              {/* Stretched link: the whole card is clickable, one tab stop. */}
              <a
                href="#enquiry"
                data-interest={property.slug}
                className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-1 focus-visible:after:outline-offset-4 focus-visible:after:outline-forest"
              >
                {property.name}
                <span className="sr-only">: enquire about this demonstration listing</span>
              </a>
            </h3>
          </div>
          <ArrowIcon className="mt-1 size-4 shrink-0 text-forest transition-transform duration-500 ease-editorial group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </div>

        <p className="mt-3 flex items-baseline gap-2.5 text-[0.9375rem] text-ink">
          {property.samplePrice}
          <span className="eyebrow text-[0.5625rem] text-muted">Sample price</span>
        </p>

        <div className="mt-4 border-t border-rule pt-3.5">
          <ul className="flex flex-wrap gap-x-2 text-[0.8125rem] text-muted">
            {formatSpecs(property).map((spec, i) => (
              <li key={spec} className="flex gap-2">
                {i > 0 && <span aria-hidden="true">/</span>}
                {spec}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </article>
  );
}
