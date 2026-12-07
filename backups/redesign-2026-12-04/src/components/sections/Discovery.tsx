import { discoveryCategories } from "@/content/discovery";
import { ScrollReveal } from "@/components/motion/ScrollReveal";
import { DiscoveryExplorer } from "./DiscoveryExplorer";

export function Discovery() {
  return (
    <ScrollReveal
      id="discover"
      aria-labelledby="discover-title"
      className="mt-28 scroll-mt-0 bg-forest text-ivory lg:mt-44"
    >
      <DiscoveryExplorer
        categories={discoveryCategories}
        intro={
          <>
            <p data-animate="fade" className="eyebrow text-sage">
              Find your kind of extraordinary
            </p>
            <h2
              id="discover-title"
              data-animate="fade"
              className="mt-6 font-display text-heading font-medium text-ivory"
            >
              Where do you <span className="block">feel at <em className="italic">home?</em></span>
            </h2>
            <p
              data-animate="fade"
              className="mt-8 max-w-[24rem] text-[0.9375rem] leading-relaxed text-ivory/80"
            >
              By the water, in the city, or a world of your own. Discover a
              place that speaks to you.
            </p>
          </>
        }
      />
    </ScrollReveal>
  );
}
