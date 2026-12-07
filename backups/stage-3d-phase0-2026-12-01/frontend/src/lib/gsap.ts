"use client";

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

// Register once for the whole client bundle.
gsap.registerPlugin(ScrollTrigger, useGSAP);

gsap.defaults({ ease: "power3.out" });

/** Matches only when the visitor has not asked for reduced motion. */
export const MOTION_OK = "(prefers-reduced-motion: no-preference)";

export { gsap, ScrollTrigger, useGSAP };
