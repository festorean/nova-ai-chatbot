"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { NavItem } from "@/content/site";
import { ArrowIcon } from "@/components/ui/ArrowIcon";
import { Wordmark } from "@/components/ui/Wordmark";

type MobileMenuProps = {
  items: NavItem[];
  enquiryHref: string;
};

/**
 * Full-screen navigation for small and medium screens.
 * Built on a modal <dialog>: the browser handles focus containment, Esc to
 * close, and making the page behind it inert.
 */
export function MobileMenu({ items, enquiryHref }: MobileMenuProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  const show = () => {
    dialogRef.current?.showModal();
    setOpen(true);
  };
  const close = () => dialogRef.current?.close();

  // With cacheComponents, Next.js keeps pages mounted but hidden (<Activity>)
  // after navigation. Close the menu when hidden so it never reappears open.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      dialog?.close();
      setOpen(false);
    };
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={show}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="mobile-menu"
        className="-mr-3 inline-flex size-12 items-center justify-center lg:hidden"
      >
        <span className="sr-only">Open menu</span>
        <span aria-hidden="true" className="flex w-6 flex-col gap-[7px]">
          <span className="h-px w-full bg-forest" />
          <span className="h-px w-full bg-forest" />
        </span>
      </button>

      <dialog
        id="mobile-menu"
        ref={dialogRef}
        aria-label="Menu"
        onClose={() => setOpen(false)}
        className="m-0 h-dvh max-h-none w-full max-w-none bg-ivory p-0 text-ink opacity-100 transition-[opacity,translate,display,overlay] transition-discrete duration-500 ease-editorial backdrop:bg-transparent starting:translate-y-2 starting:opacity-0 [&:not([open])]:translate-y-2 [&:not([open])]:opacity-0 lg:hidden"
      >
        <div className="flex h-full flex-col px-6 sm:px-10">
          <div className="flex items-center justify-between border-b border-rule py-6">
            <Wordmark />
            <button
              type="button"
              onClick={close}
              autoFocus
              className="-mr-3 inline-flex size-12 items-center justify-center"
            >
              <span className="sr-only">Close menu</span>
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="size-6 stroke-forest"
                fill="none"
                strokeWidth="1"
              >
                <path d="M5 5l14 14M19 5 5 19" />
              </svg>
            </button>
          </div>

          <nav aria-label="Primary" className="flex-1 pt-10">
            <ul className="flex flex-col">
              {items.map((item, i) => (
                <li key={item.href} className="border-b border-rule">
                  <a
                    href={item.href}
                    onClick={close}
                    className="flex items-baseline gap-5 py-5 font-display text-[2.5rem] leading-none text-forest sm:text-5xl"
                  >
                    <span className="eyebrow text-muted">0{i + 1}</span>
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="pb-[max(2rem,env(safe-area-inset-bottom))]">
            <a
              href={enquiryHref}
              onClick={close}
              className="flex items-center justify-between bg-forest px-6 py-5 text-[0.9375rem] text-ivory"
            >
              Make an enquiry
              <ArrowIcon className="size-4" />
            </a>
          </div>
        </div>
      </dialog>
    </>
  );
}
