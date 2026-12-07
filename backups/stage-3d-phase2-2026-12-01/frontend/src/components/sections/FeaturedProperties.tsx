import { properties } from "@/content/properties";
import { ScrollReveal } from "@/components/motion/ScrollReveal";
import { ArrowIcon } from "@/components/ui/ArrowIcon";
import { PropertyCard } from "./PropertyCard";

/*
 * An editorial, deliberately uneven composition:
 *   desktop  — a large portrait, a tall narrow card set low, a smaller card set high
 *   tablet   — a wide lead image, then two offset portraits
 *   mobile   — single column, each with its own proportion
 */
const layout = [
  {
    className: "md:col-span-2 lg:col-span-5",
    aspect: "aspect-[4/5] md:aspect-[16/10] lg:aspect-[4/5]",
    sizes: "(min-width: 1440px) 532px, (min-width: 1024px) 38vw, (min-width: 768px) calc(100vw - 80px), calc(100vw - 48px)",
  },
  {
    className: "lg:col-span-3 lg:col-start-7 lg:mt-40",
    aspect: "aspect-[3/4] lg:aspect-[2/3]",
    sizes: "(min-width: 1440px) 310px, (min-width: 1024px) 23vw, (min-width: 768px) 45vw, calc(100vw - 48px)",
  },
  {
    className: "md:mt-20 lg:col-span-3 lg:col-start-10 lg:mt-12",
    aspect: "aspect-square md:aspect-[3/4] lg:aspect-[4/5]",
    sizes: "(min-width: 1440px) 310px, (min-width: 1024px) 23vw, (min-width: 768px) 45vw, calc(100vw - 48px)",
  },
] as const;

export function FeaturedProperties() {
  return (
    <ScrollReveal
      id="properties"
      aria-labelledby="featured-title"
      className="mx-auto w-full max-w-[90rem] scroll-mt-8 px-6 pt-28 sm:px-10 lg:px-16 lg:pt-40"
    >
      <header className="grid gap-6 lg:grid-cols-12 lg:items-end">
        <div className="lg:col-span-8">
          <p data-animate="fade" className="eyebrow text-muted">
            The selected collection
          </p>
          <h2
            id="featured-title"
            data-animate="fade"
            className="mt-5 font-display text-heading font-medium text-forest"
          >
            Extraordinary by <em className="italic">nature.</em>
          </h2>
        </div>
        <p
          data-animate="fade"
          className="max-w-[20rem] text-[0.9375rem] leading-relaxed text-muted lg:col-span-3 lg:col-start-10 lg:pb-2"
        >
          Distinctive homes. Carefully chosen. Never ordinary.
        </p>
      </header>

      <div className="mt-14 grid gap-x-6 gap-y-16 md:grid-cols-2 md:gap-x-10 lg:mt-20 lg:grid-cols-12 lg:gap-x-6">
        {properties.map((property, i) => (
          <PropertyCard key={property.slug} property={property} {...layout[i]} />
        ))}
      </div>

      <footer className="mt-20 lg:mt-28">
        <div
          data-animate="line"
          aria-hidden="true"
          className="h-px bg-rule"
        />
        <div
          data-animate="fade"
          className="flex flex-col gap-6 pt-7 md:flex-row md:items-end md:justify-between"
        >
          <p className="font-display text-[1.625rem] leading-tight text-forest lg:text-[1.875rem]">
            A sense of place. A different point of view.
          </p>
          <div className="flex flex-col gap-2 md:items-end">
            <a
              href="#enquiry"
              className="group inline-flex items-center gap-2.5 text-[0.9375rem] text-ink underline-offset-[6px] hover:underline"
            >
              Enquire about the collection
              <ArrowIcon className="size-3.5 transition-transform duration-500 ease-editorial group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </a>
            <p className="eyebrow text-[0.5625rem] text-muted">
              Demonstration listings · Prices are samples
            </p>
          </div>
        </div>
      </footer>
    </ScrollReveal>
  );
}
