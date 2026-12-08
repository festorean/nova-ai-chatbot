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
      className="hidden h-px min-w-8 flex-1 bg-chalk/25 lg:block"
    />
  );
}

/**
 * Full-bleed hero: the featured photograph fills the first screen, running up
 * beneath the header, with the statement set over it. Legibility comes from a flat ink
 * veil over the photo (the brand uses no gradients).
 */
export function Hero() {
  return (
    <HeroMotion>
      {/* Pulled up beneath the 4.5rem sticky header, which stays transparent
          over the photograph until the page scrolls (HeaderShell). */}
      <div className="relative isolate -mt-[4.5rem] flex min-h-[max(38rem,100svh)] flex-col overflow-hidden bg-ink text-chalk">
        {/* ── Photograph ─────────────────────────────────────────── */}
        <div
          data-hero="frame"
          data-reveal
          className="absolute inset-0 -z-10 overflow-hidden"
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
                sizes="100vw"
                className={`object-cover ${property.image.position}`}
              />
            </div>
          </div>
          {/* Flat veil for legibility, no gradient (brand rule). 65% keeps solid
              chalk small text at 4.5:1 or more over the brightest part of this photo. */}
          <div aria-hidden="true" className="absolute inset-0 bg-ink/65" />
        </div>

        <div className="mx-auto flex w-full max-w-[90rem] flex-1 flex-col px-6 sm:px-10 lg:px-16">
          {/* ── Statement ─────────────────────────────────────────── */}
          <div className="flex flex-1 flex-col justify-end pb-12 pt-[8.5rem] sm:pb-16 lg:pb-20">
            <p data-hero="eyebrow" data-reveal className="eyebrow text-chalk">
              Exceptional homes. Remarkable lives.
            </p>

            <div className="grid grid-cols-12 gap-x-6 pt-5 sm:pt-7">
              <h1
                id="hero-title"
                className="col-span-12 font-display text-display font-normal text-chalk lg:col-span-7"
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

              <div className="relative col-span-12 mt-8 flex flex-col gap-8 sm:mt-10 md:flex-row md:items-end md:justify-between lg:col-span-5 lg:col-start-8 lg:mb-[1.6rem] lg:ml-12 lg:mt-0 lg:flex-col lg:items-start lg:justify-end lg:gap-9 lg:self-end lg:pl-14 xl:ml-16 xl:pl-[4.25rem]">
                {/* Vertical divider (large screens only) */}
                <span
                  aria-hidden="true"
                  data-hero="rule"
                  data-reveal
                  className="absolute inset-y-0 left-0 hidden w-px origin-top bg-chalk/25 lg:block"
                />

                <p
                  data-hero="fade"
                  data-reveal
                  className="max-w-[23rem] text-[0.9375rem] leading-relaxed text-chalk"
                >
                  <span className="sm:block">A considered collection of exceptional homes.</span>{" "}
                  <span className="sm:block">For the way you want to live.</span>
                </p>

                <a
                  href="#properties"
                  data-hero="fade"
                  data-reveal
                  className="group inline-flex w-full max-w-[20rem] shrink-0 items-center justify-between gap-8 whitespace-nowrap bg-chalk px-6 py-4 text-[0.75rem] font-medium uppercase tracking-[0.16em] text-ink transition-colors duration-300 hover:bg-stone focus-visible:outline-chalk sm:w-auto lg:min-w-[16rem] lg:py-[0.9rem]"
                >
                  Discover our properties
                  <ArrowIcon className="size-3.5 text-bronze-text transition-transform duration-500 ease-editorial group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </a>
              </div>
            </div>
          </div>

          {/* ── Caption ─────────────────────────────────────────── */}
          <div className="grid grid-cols-[auto_1fr] items-baseline gap-x-8 gap-y-1 border-t border-chalk/25 py-5 sm:py-6 md:pr-36 lg:flex lg:pr-32 lg:items-center lg:gap-8 lg:py-7 xl:gap-10">
            <span data-hero="after" data-reveal className="eyebrow row-span-2 flex flex-col gap-1.5 text-chalk lg:shrink-0">
              <span className="lg:whitespace-nowrap">The Nova Collection</span>
              <span>
                <span className="sr-only">Featured property </span>
                {pad(featuredIndex.current)} / {pad(featuredIndex.total)}
              </span>
            </span>

            <Hairline />

            <span
              data-hero="after"
              data-reveal
              className="font-display text-title font-medium text-chalk lg:shrink-0 lg:text-[2rem]"
            >
              {property.name}
            </span>

            <Hairline />

            <span data-hero="after" data-reveal className="flex flex-col gap-1.5 lg:shrink-0">
              <span className="text-[0.8125rem] text-chalk lg:text-[0.875rem]">
                {property.location}
                <span aria-hidden="true" className="mx-2 text-chalk">·</span>
                {property.samplePrice}
              </span>
              <span className="eyebrow text-chalk">
                <span className="whitespace-nowrap">Demonstration listing</span>{" "}
                · <span className="whitespace-nowrap">Sample price</span>
              </span>
            </span>

            <Hairline />

            <span
              data-hero="after"
              data-reveal
              className="col-span-2 mt-4 border-t border-chalk/25 pt-4 lg:mt-0 lg:shrink-0 lg:border-0 lg:pt-0"
            >
              <a
                href="#properties"
                className="group inline-flex items-center gap-2.5 whitespace-nowrap text-[0.875rem] text-chalk underline-offset-[6px] hover:underline focus-visible:outline-chalk lg:text-[0.9375rem]"
              >
                Explore the residence
                <ArrowIcon className="size-3.5 transition-transform duration-500 ease-editorial group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </a>
            </span>
          </div>
        </div>
      </div>
    </HeroMotion>
  );
}
