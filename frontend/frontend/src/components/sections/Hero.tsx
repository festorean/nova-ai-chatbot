import Image from "next/image";
import { featuredHero as property, featuredIndex } from "@/content/properties";
import { ArrowIcon } from "@/components/ui/ArrowIcon";
import { HeroMotion } from "./HeroMotion";

const pad = (n: number) => String(n).padStart(2, "0");

/** Hairline that separates caption items on large screens. */
function Hairline() {
  return (
    <span
      aria-hidden="true"
      data-hero="hair"
      data-reveal
      className="hidden h-px min-w-8 flex-1 bg-rule lg:block"
    />
  );
}

export function Hero() {
  return (
    <HeroMotion>
      <div className="mx-auto w-full max-w-[90rem] px-6 sm:px-10 lg:px-16">
        {/* ── Statement ─────────────────────────────────────────── */}
        <p
          data-hero="eyebrow"
          data-reveal
          className="eyebrow pt-8 text-bronze-text sm:pt-10 lg:pt-9"
        >
          Exceptional homes. Remarkable lives.
        </p>

        <div className="grid grid-cols-12 gap-x-6 pt-5 sm:pt-7 lg:pt-3">
          <h1
            id="hero-title"
            className="col-span-12 font-display text-display font-normal text-ink lg:col-span-7"
          >
            <span className="mask-line">
              <span data-hero="line" data-reveal>
                Find a place
              </span>
            </span>
            <span className="mask-line pr-[0.1em]">
              <span data-hero="line" data-reveal>
                beyond <em className="italic">ordinary.</em>
              </span>
            </span>
          </h1>

          <div className="relative col-span-12 mt-7 flex flex-col gap-8 sm:mt-10 md:flex-row md:items-end md:justify-between lg:col-span-5 lg:col-start-8 lg:mb-[1.6rem] lg:ml-12 xl:ml-16 lg:mt-0 lg:flex-col lg:items-start lg:justify-end lg:gap-9 lg:self-end lg:pl-14 xl:pl-[4.25rem]">
            {/* Vertical divider (large screens only) */}
            <span
              aria-hidden="true"
              data-hero="rule"
              data-reveal
              className="absolute inset-y-0 left-0 hidden w-px origin-top bg-rule lg:block"
            />

            <p
              data-hero="fade"
              data-reveal
              className="max-w-[23rem] text-[0.9375rem] leading-relaxed text-muted lg:text-[0.9375rem]"
            >
              <span className="sm:block">A considered collection of exceptional homes.</span>{" "}
              <span className="sm:block">For the way you want to live.</span>
            </p>

            <a
              href="#properties"
              data-hero="fade"
              data-reveal
              className="group inline-flex w-full max-w-[20rem] shrink-0 items-center justify-between gap-8 whitespace-nowrap bg-ink px-6 py-4 text-[0.75rem] font-medium uppercase tracking-[0.16em] text-chalk transition-colors duration-300 hover:bg-ink-deep sm:w-auto lg:min-w-[16rem] lg:py-[0.9rem]"
            >
              Discover our properties
              <ArrowIcon className="size-3.5 text-bronze transition-transform duration-500 ease-editorial group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </a>
          </div>
        </div>

        {/* ── Featured image ───────────────────────────────────── */}
        <figure className="-mx-2 mt-10 sm:-mx-4 sm:mt-14 lg:mx-0 lg:mt-5">
          <div
            data-hero="frame"
            data-reveal
            className="relative aspect-[5/6] overflow-hidden bg-stone sm:aspect-[16/10] lg:aspect-[10/3]"
          >
            <div data-hero="parallax" className="absolute inset-0 will-change-transform">
              <div data-hero="media" className="absolute inset-0">
                <Image
                  src={property.image.src}
                  alt={property.image.alt}
                  fill
                  preload
                  quality={85}
                  placeholder="blur"
                  blurDataURL={property.image.blurDataURL}
                  sizes="(min-width: 1440px) 1312px, (min-width: 1024px) calc(100vw - 128px), (min-width: 640px) calc(100vw - 48px), calc(100vw - 32px)"
                  className={`object-cover ${property.image.position}`}
                />
              </div>
            </div>

            <span
              data-hero="after"
              data-reveal
              className="absolute left-4 top-4 bg-chalk px-3.5 py-2 font-sans text-eyebrow tracking-[0.2em] text-ink uppercase sm:left-6 sm:top-6 lg:left-7 lg:top-7 lg:px-5 lg:py-2.5"
            >
              The Nova Collection
            </span>
          </div>

          {/* ── Caption ─────────────────────────────────────────── */}
          <figcaption className="grid grid-cols-[auto_1fr] items-baseline gap-x-8 gap-y-1 px-2 pt-5 sm:px-4 sm:pt-6 lg:flex lg:items-center lg:gap-8 lg:px-0 lg:pt-7 xl:gap-10">
            <span
              data-hero="after"
              data-reveal
              className="eyebrow row-span-2 text-ink lg:shrink-0"
            >
              <span className="sr-only">Featured property </span>
              {pad(featuredIndex.current)} / {pad(featuredIndex.total)}
            </span>

            <Hairline />

            <span
              data-hero="after"
              data-reveal
              className="font-display text-title font-medium text-ink lg:shrink-0 lg:text-[2rem]"
            >
              {property.name}
            </span>

            <Hairline />

            <span
              data-hero="after"
              data-reveal
              className="flex flex-col gap-1.5 lg:shrink-0"
            >
              <span className="text-[0.8125rem] text-ink lg:text-[0.875rem]">
                {property.location}
                <span aria-hidden="true" className="mx-2 text-muted">·</span>
                {property.samplePrice}
              </span>
              <span className="eyebrow text-ink">
                <span className="whitespace-nowrap">Demonstration listing</span>{" "}
                · <span className="whitespace-nowrap">Sample price</span>
              </span>
            </span>

            <Hairline />

            <span
              data-hero="after"
              data-reveal
              className="col-span-2 mt-4 border-t border-rule pt-4 lg:mt-0 lg:shrink-0 lg:border-0 lg:pt-0"
            >
              <a
                href="#properties"
                className="group inline-flex items-center gap-2.5 whitespace-nowrap text-[0.875rem] text-ink underline-offset-[6px] hover:underline lg:text-[0.9375rem]"
              >
                Explore the residence
                <ArrowIcon className="size-3.5 transition-transform duration-500 ease-editorial group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </a>
            </span>
          </figcaption>
        </figure>
      </div>
    </HeroMotion>
  );
}
