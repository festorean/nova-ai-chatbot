import { primaryNav, enquiryHref } from "@/content/site";
import { Wordmark } from "@/components/ui/Wordmark";
import { ArrowIcon } from "@/components/ui/ArrowIcon";
import { MobileMenu } from "./MobileMenu";

export function SiteHeader() {
  return (
    <header id="top" className="mx-auto w-full max-w-[90rem] px-6 sm:px-10 lg:px-16">
      <div className="relative flex items-center justify-between gap-8 border-b border-rule py-4 lg:py-3.5">
        <Wordmark />

        <nav
          aria-label="Primary"
          className="absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 lg:block"
        >
          <ul className="flex items-center gap-14 xl:gap-[4.25rem]">
            {primaryNav.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="group relative py-2 text-[0.9375rem] text-ink transition-colors duration-300 hover:text-forest"
                >
                  {item.label}
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-1 h-px origin-left scale-x-0 bg-forest transition-transform duration-500 ease-editorial group-hover:scale-x-100 group-focus-visible:scale-x-100"
                  />
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <a
          href={enquiryHref}
          className="group hidden items-center gap-12 border border-forest px-6 py-3.5 text-[0.9375rem] text-ink transition-colors duration-300 hover:bg-forest hover:text-ivory lg:inline-flex"
        >
          Make an enquiry
          <ArrowIcon className="size-3.5 transition-transform duration-500 ease-editorial group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </a>

        <MobileMenu items={primaryNav} enquiryHref={enquiryHref} />
      </div>
    </header>
  );
}
