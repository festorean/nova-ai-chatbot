"use client";

import { useRef, type ReactNode } from "react";
import { gsap, useGSAP, MOTION_OK } from "@/lib/gsap";

/**
 * Entrance choreography for the hero. Wraps server-rendered markup and
 * animates elements marked with data-hero="…". Everything is created inside
 * useGSAP's context, so it is reverted on unmount (and when <Activity>
 * hides the page). With reduced motion, nothing here runs and the CSS gate
 * in globals.css never hides anything.
 */
export function HeroMotion({ children }: { children: ReactNode }) {
  const scope = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add(MOTION_OK, () => {
        const q = gsap.utils.selector(scope);
        const revealed = q("[data-reveal]");
        gsap.set(revealed, { opacity: 1, animation: "none" });

        const tl = gsap.timeline({ defaults: { ease: "expo.out" } });

        tl.from(q('[data-hero="eyebrow"]'), { opacity: 0, y: 10, duration: 1 }, 0)
          .from(
            q('[data-hero="line"]'),
            { yPercent: 108, duration: 1.4, stagger: 0.12 },
            0.1,
          )
          .fromTo(
            q('[data-hero="frame"]'),
            { clipPath: "inset(0% 0% 100% 0%)" },
            { clipPath: "inset(0% 0% 0% 0%)", duration: 1.6, ease: "expo.inOut" },
            0.3,
          )
          .from(
            q('[data-hero="media"]'),
            { scale: 1.14, duration: 2.4, ease: "expo.out" },
            0.5,
          )
          .from(
            q('[data-hero="rule"]'),
            { scaleY: 0, duration: 1.3, ease: "expo.inOut" },
            0.45,
          )
          .from(
            q('[data-hero="fade"]'),
            { opacity: 0, y: 16, duration: 1.1, stagger: 0.08 },
            0.55,
          )
          .from(
            q('[data-hero="after"]'),
            { opacity: 0, y: 8, duration: 1, stagger: 0.06 },
            1.3,
          )
          .from(
            q('[data-hero="hair"]'),
            { scaleX: 0, transformOrigin: "left center", duration: 1.2, stagger: 0.1, ease: "expo.inOut" },
            1.25,
          );

        // A slow drift as the hero leaves the viewport. Transform-only,
        // scrubbed to scroll position, no pinning. Scaling from the centre
        // adds 7% at each edge, more than the 6% drift, so the photo's top
        // edge never comes into view.
        gsap.to(q('[data-hero="parallax"]'), {
          yPercent: 6,
          scale: 1.14,
          ease: "none",
          scrollTrigger: {
            trigger: q('[data-hero="frame"]')[0],
            start: "top top",
            end: "bottom top",
            scrub: 0.6,
          },
        });
      });
    },
    { scope },
  );

  return (
    <section ref={scope} aria-labelledby="hero-title" className="relative">
      {children}
    </section>
  );
}
