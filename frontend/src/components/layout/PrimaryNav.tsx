"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { NavItem } from "@/content/site";

/**
 * Desktop navigation. On the home page, the link for the section in the
 * middle of the screen is marked as the current location.
 */
export function PrimaryNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    if (pathname !== "/") return;
    const sections = items
      .map((item) => document.getElementById(item.href.split("#")[1] ?? ""))
      .filter((el): el is HTMLElement => el !== null);
    const visible = new Set<string>();
    // A thin band across the middle of the screen: one section at a time.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        const current = sections.find((el) => visible.has(el.id));
        setActive(current ? current.id : null);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    sections.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [items, pathname]);

  // Only the home page has these sections.
  const current = pathname === "/" ? active : null;

  return (
    <nav aria-label="Primary" className="hidden lg:block">
      <ul className="flex items-center gap-10 xl:gap-14">
        {items.map((item) => {
          const isActive = current !== null && item.href.endsWith(`#${current}`);
          return (
            <li key={item.href}>
              <a
                href={item.href}
                aria-current={isActive ? "location" : undefined}
                className="group relative block py-2 text-[0.75rem] font-medium uppercase tracking-[0.16em] text-ink/75 transition-colors duration-300 hover:text-ink aria-[current=location]:text-ink group-data-[overlay=true]/header:text-chalk group-data-[overlay=true]/header:hover:text-chalk group-data-[overlay=true]/header:aria-[current=location]:text-chalk group-data-[overlay=true]/header:focus-visible:outline-chalk"
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0.5 h-px origin-left scale-x-0 bg-bronze transition-transform duration-500 ease-editorial group-hover:scale-x-100 group-focus-visible:scale-x-100 group-aria-[current=location]:scale-x-100"
                />
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
