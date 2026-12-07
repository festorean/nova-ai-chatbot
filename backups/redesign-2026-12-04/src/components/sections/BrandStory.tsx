import Image from "next/image";
import { storyImage } from "@/content/story";
import { ScrollReveal } from "@/components/motion/ScrollReveal";
import { ArrowIcon } from "@/components/ui/ArrowIcon";

/*
 * Asymmetric: on large screens the photograph bleeds off the left edge of the
 * viewport, and the text sits in a narrow column on the right.
 */
export function BrandStory() {
  return (
    <ScrollReveal
      id="story"
      aria-labelledby="story-title"
      className="scroll-mt-8 pt-28 lg:pt-44"
    >
      <div className="mx-auto grid w-full max-w-[90rem] gap-12 lg:grid-cols-12 lg:items-center lg:gap-6">
        <figure className="px-4 sm:px-10 lg:col-span-6 lg:pl-0 lg:pr-0">
          <div
            data-animate="image"
            className="relative aspect-[4/5] overflow-hidden bg-stone sm:aspect-[4/3] lg:aspect-[9/10] lg:max-h-[52rem]"
          >
            <div data-animate-inner className="absolute inset-0">
              <Image
                src={storyImage.src}
                alt={storyImage.alt}
                fill
                sizes="(min-width: 1440px) 720px, (min-width: 1024px) 50vw, 100vw"
                placeholder="blur"
                blurDataURL={storyImage.blurDataURL}
                className={`object-cover ${storyImage.position}`}
              />
            </div>
          </div>
          <figcaption
            data-animate="fade"
            className="eyebrow mt-4 px-2 text-[0.625rem] text-muted sm:px-0 lg:pl-16"
          >
            01 — The Nova perspective
          </figcaption>
        </figure>

        <div className="px-6 sm:px-10 lg:col-span-5 lg:col-start-8 lg:px-0 lg:pr-16">
          <p data-animate="fade" className="eyebrow text-muted">
            A more considered approach
          </p>
          <h2
            id="story-title"
            data-animate="fade"
            className="mt-6 font-display text-heading font-medium text-forest"
          >
            Not just a property.{" "}
            <span className="block">
              A feeling of <em className="italic">belonging.</em>
            </span>
          </h2>

          <p
            data-animate="fade"
            className="mt-8 font-display text-lede text-ink lg:mt-10"
          >
            We believe a home should move you.
          </p>

          <div
            data-animate="fade"
            className="mt-6 max-w-[30rem] space-y-5 text-[0.9375rem] leading-relaxed text-muted"
          >
            <p>
              The light in a room. The view beyond a window. The way a place
              makes you feel. Some things can’t be measured in square metres.
            </p>
            <p>
              At Nova, we bring a discerning eye and a personal approach to
              finding remarkable homes — and the people who belong in them.
            </p>
          </div>

          <a
            href="#story"
            data-animate="fade"
            className="group mt-10 inline-flex items-center gap-2.5 border-b border-forest pb-3 pr-10 text-[0.9375rem] text-ink lg:mt-12"
          >
            Discover our story
            <ArrowIcon className="size-3.5 transition-transform duration-500 ease-editorial group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </a>
        </div>
      </div>
    </ScrollReveal>
  );
}
