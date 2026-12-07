"use client";

import { useRef, type ComponentPropsWithoutRef, type ElementType } from "react";
import { gsap, ScrollTrigger, useGSAP, MOTION_OK } from "@/lib/gsap";

type ScrollRevealProps<T extends ElementType> = {
  as?: T;
} & ComponentPropsWithoutRef<T>;

/**
 * Scroll-triggered reveals for one section. Marks inside the section:
 *
 *   data-animate="fade"   fades and rises 24px when it enters the viewport
 *   data-animate="image"  wipes open top-down; its [data-animate-inner]
 *                         child settles from a slight zoom
 *   data-animate="line"   draws a hairline from the left
 *
 * Each plays once. Server markup stays server-rendered; only this wrapper
 * is a client component. With reduced motion nothing runs and the CSS gate
 * in globals.css never hides anything.
 */
export function ScrollReveal<T extends ElementType = "section">({
  as,
  children,
  ...rest
}: ScrollRevealProps<T>) {
  const Tag = (as ?? "section") as ElementType;
  const scope = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add(MOTION_OK, () => {
        const q = gsap.utils.selector(scope);
        gsap.set(q("[data-animate]"), { opacity: 1, animation: "none" });

        // Text and small elements: batched so siblings entering together stagger.
        gsap.set(q('[data-animate="fade"]'), { opacity: 0, y: 24 });
        ScrollTrigger.batch(q('[data-animate="fade"]'), {
          start: "top 88%",
          once: true,
          onEnter: (els) =>
            gsap.to(els, { opacity: 1, y: 0, duration: 1.1, ease: "expo.out", stagger: 0.09 }),
        });

        q('[data-animate="image"]').forEach((frame) => {
          const inner = frame.querySelector("[data-animate-inner]");
          const tl = gsap.timeline({
            scrollTrigger: { trigger: frame, start: "top 85%", once: true },
          });
          tl.fromTo(
            frame,
            { clipPath: "inset(0% 0% 100% 0%)" },
            { clipPath: "inset(0% 0% 0% 0%)", duration: 1.4, ease: "expo.inOut" },
          );
          if (inner) tl.from(inner, { scale: 1.12, duration: 2, ease: "expo.out" }, 0.15);
        });

        q('[data-animate="line"]').forEach((line) => {
          gsap.from(line, {
            scaleX: 0,
            transformOrigin: "left center",
            duration: 1.2,
            ease: "expo.inOut",
            scrollTrigger: { trigger: line, start: "top 92%", once: true },
          });
        });
      });
    },
    { scope },
  );

  return (
    <Tag ref={scope} {...rest}>
      {children}
    </Tag>
  );
}
