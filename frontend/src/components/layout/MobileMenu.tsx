"use client";

import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import type { NavItem } from "@/content/site";
import { ArrowIcon } from "@/components/ui/ArrowIcon";
import { Wordmark } from "@/components/ui/Wordmark";

type MobileMenuProps = {
  items: NavItem[];
  enquiryHref: string;
  enquiryLabel: string;
};

/**
 * A drawer from the right for small and medium screens.
 * Built on a modal <dialog>: the browser handles focus containment, Esc to
 * close, and making the page behind it inert. A click on the dimmed page
 * beside it closes it too.
 */
export function MobileMenu({ items, enquiryHref, enquiryLabel }: MobileMenuProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  const show = () => {
    dialogRef.current?.showModal();
    setOpen(true);
  };
  const close = () => dialogRef.current?.close();
  // The drawer's content fills it, so a click on the dialog itself is a click
  // on its backdrop.
  const closeOnBackdrop = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget) close();
  };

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
        className="-mr-3 inline-flex size-11 items-center justify-center lg:hidden group-data-[overlay=true]/header:focus-visible:outline-chalk"
      >
        <span className="sr-only">Open menu</span>
        <span aria-hidden="true" className="flex w-6 flex-col items-end gap-[7px]">
          <span className="h-px w-full bg-ink transition-colors duration-300 group-data-[overlay=true]/header:bg-chalk" />
          <span className="h-px w-4 bg-ink transition-colors duration-300 group-data-[overlay=true]/header:bg-chalk" />
        </span>
      </button>

      <dialog
        id="mobile-menu"
        ref={dialogRef}
        aria-label="Menu"
        onClose={() => setOpen(false)}
        onClick={closeOnBackdrop}
        className="m-0 ml-auto h-dvh max-h-none w-full max-w-[26rem] bg-chalk p-0 text-ink opacity-100 transition-[opacity,translate,display,overlay] transition-discrete duration-500 ease-editorial starting:translate-x-6 starting:opacity-0 sm:border-l sm:border-rule [&:not([open])]:translate-x-6 [&:not([open])]:opacity-0 lg:hidden"
      >
        <div className="flex h-full flex-col px-6 sm:px-10">
          <div className="flex h-[4.5rem] shrink-0 items-center justify-between border-b border-rule">
            <Wordmark />
            <button
              type="button"
              onClick={close}
              autoFocus
              className="-mr-3 inline-flex size-11 items-center justify-center"
            >
              <span className="sr-only">Close menu</span>
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="size-5 stroke-ink"
                fill="none"
                strokeWidth="1"
              >
                <path d="M5 5l14 14M19 5 5 19" />
              </svg>
            </button>
          </div>

          <nav aria-label="Primary" className="flex-1 overflow-y-auto pt-8">
            <ul className="flex flex-col">
              {items.map((item, i) => (
                <li key={item.href} className="border-b border-rule">
                  <a
                    href={item.href}
                    onClick={close}
                    className="group flex items-baseline gap-5 py-5 font-display text-[2rem] leading-none text-ink"
                  >
                    <span className="eyebrow w-5 shrink-0 text-bronze-text">0{i + 1}</span>
                    <span className="transition-transform duration-500 ease-editorial group-hover:translate-x-1">
                      {item.label}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="shrink-0 pb-[max(2rem,env(safe-area-inset-bottom))] pt-6">
            <a
              href={enquiryHref}
              onClick={close}
              className="flex h-14 items-center justify-between bg-ink px-6 text-[0.75rem] font-medium uppercase tracking-[0.16em] text-chalk transition-colors duration-300 hover:bg-ink-deep"
            >
              {enquiryLabel}
              <ArrowIcon className="size-3.5 text-bronze" />
            </a>
            <p className="mt-4 text-[0.75rem] text-muted">
              A demonstration site: all properties and prices are fictional.
            </p>
          </div>
        </div>
      </dialog>
    </>
  );
}
