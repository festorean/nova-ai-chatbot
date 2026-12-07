"use client";

import { useState, type ReactNode } from "react";
import Image from "next/image";
import type { DiscoveryCategory } from "@/content/discovery";
import { ArrowIcon } from "@/components/ui/ArrowIcon";

type DiscoveryExplorerProps = {
  categories: DiscoveryCategory[];
  /** Server-rendered eyebrow, heading and intro copy. */
  intro: ReactNode;
};

/**
 * Large screens: a list on forest green; hovering or focusing a category
 * crossfades the photograph beside it.
 * Small screens: hover isn't available, so each category is its own
 * full-width image panel.
 */
export function DiscoveryExplorer({ categories, intro }: DiscoveryExplorerProps) {
  const [active, setActive] = useState(0);
  const current = categories[active];

  return (
    <div className="lg:grid lg:min-h-[46rem] lg:grid-cols-2">
      <div className="px-6 py-20 sm:px-10 sm:py-24 lg:py-28 lg:pl-[max(4rem,calc((100vw-90rem)/2+4rem))] lg:pr-16 xl:pr-24">
        {intro}

        <ul className="mt-12 border-b border-ivory/15 lg:mt-16">
          {categories.map((category, i) => {
            const isActive = i === active;
            return (
              <li key={category.slug} className="border-t border-ivory/15">
                {/* Small screens: image panel */}
                <a
                  href="#enquiry"
                  data-interest={category.slug}
                  data-animate="fade"
                  className="group block py-5 lg:hidden"
                >
                  <span className="relative block aspect-[4/3] overflow-hidden bg-forest-deep sm:aspect-[16/9]">
                    <Image
                      src={category.image.src}
                      alt=""
                      fill
                      sizes="(min-width: 640px) calc(100vw - 80px), calc(100vw - 48px)"
                      placeholder="blur"
                      blurDataURL={category.image.blurDataURL}
                      className={`object-cover ${category.image.position}`}
                    />
                  </span>
                  <span className="mt-4 flex items-center justify-between gap-6">
                    <span>
                      <span className="block font-display text-[1.75rem] leading-tight text-ivory">
                        {category.title}
                      </span>
                      <span className="mt-1 block text-[0.8125rem] text-ivory/75">
                        {category.caption}
                      </span>
                    </span>
                    <ArrowIcon className="size-4 shrink-0 text-ivory" />
                  </span>
                </a>

                {/* Large screens: list row driving the photograph */}
                <a
                  href="#enquiry"
                  data-interest={category.slug}
                  data-animate="fade"
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  aria-describedby={isActive ? "discovery-caption" : undefined}
                  className="group hidden items-center justify-between gap-6 py-6 lg:flex"
                >
                  <span className="flex items-baseline gap-6">
                    <span className="eyebrow text-[0.625rem] text-sage">0{i + 1}</span>
                    <span
                      className={`font-display text-[2rem] leading-none transition-[color,translate] duration-700 ease-editorial ${
                        isActive ? "translate-x-2 text-ivory" : "text-ivory/65"
                      }`}
                    >
                      {category.title}
                    </span>
                  </span>
                  <ArrowIcon
                    className={`size-4 shrink-0 transition-[color,translate] duration-500 ease-editorial ${
                      isActive ? "-translate-y-0.5 translate-x-0.5 text-ivory" : "text-ivory/50"
                    }`}
                  />
                  <span className="sr-only">: enquire about {category.title.toLowerCase()}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Large screens: the crossfading photograph */}
      <figure
        data-animate="image"
        className="relative hidden overflow-hidden bg-forest-deep lg:block"
      >
        <div data-animate-inner className="absolute inset-0">
          {categories.map((category, i) => (
            <Image
              key={category.slug}
              src={category.image.src}
              alt={category.image.alt}
              aria-hidden={i !== active}
              fill
              sizes="50vw"
              placeholder="blur"
              blurDataURL={category.image.blurDataURL}
              className={`object-cover transition-[opacity,scale] duration-[1200ms] ease-editorial ${category.image.position} ${
                i === active ? "scale-100 opacity-100" : "opacity-0 motion-safe:scale-[1.04]"
              }`}
            />
          ))}
        </div>
        <figcaption
          id="discovery-caption"
          className="absolute bottom-8 left-8 right-8 max-w-[24rem] bg-ivory px-5 py-4 xl:bottom-10 xl:left-10"
        >
          <span className="eyebrow block text-[0.5625rem] text-muted">{current.title}</span>
          <span key={current.slug} className="mt-1 block text-[0.875rem] text-ink">
            {current.caption}
          </span>
        </figcaption>
      </figure>
    </div>
  );
}
