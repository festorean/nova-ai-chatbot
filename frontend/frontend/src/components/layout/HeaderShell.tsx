"use client";

import { useEffect, useState, type ReactNode } from "react";

/**
 * The header frame. It stays at the top of the screen: at the top of the
 * page it has no background of its own, so it sits within the hero, and once
 * the page scrolls it turns solid with a hairline beneath. Its height never
 * changes, so nothing below it moves.
 */
export function HeaderShell({ children }: { children: ReactNode }) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      setScrolled(window.scrollY > 8);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update); // the page may open already scrolled
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      {/* "Back to top" lands here: the header itself sticks, so a link to it
          would not scroll once it is stuck. */}
      <div id="top" aria-hidden="true" />
      <header
        data-scrolled={scrolled}
        className="sticky top-0 z-40 border-b border-transparent transition-[background-color,border-color] duration-500 ease-editorial data-[scrolled=true]:border-rule data-[scrolled=true]:bg-chalk"
      >
        {children}
      </header>
    </>
  );
}
