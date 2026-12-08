import { primaryNav, enquiryHref, enquiryLabel } from "@/content/site";
import { Wordmark } from "@/components/ui/Wordmark";
import { ArrowIcon } from "@/components/ui/ArrowIcon";
import { HeaderShell } from "./HeaderShell";
import { PrimaryNav } from "./PrimaryNav";
import { MobileMenu } from "./MobileMenu";

/** Wordmark left, navigation centred, the enquiry action right. */
export function SiteHeader() {
  return (
    <HeaderShell>
      <div className="mx-auto flex h-[4.5rem] w-full max-w-[90rem] items-center justify-between gap-6 px-6 sm:px-10 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:gap-10 lg:px-16">
        <div className="flex text-ink transition-colors duration-300 group-data-[overlay=true]/header:text-chalk group-data-[overlay=true]/header:*:focus-visible:outline-chalk">
          <Wordmark tone="current" />
        </div>

        <PrimaryNav items={primaryNav} />

        <div className="flex items-center justify-end gap-3">
          <a
            href={enquiryHref}
            className="group hidden h-10 items-center gap-3 bg-ink px-5 text-[0.75rem] font-medium uppercase tracking-[0.16em] text-chalk transition-colors duration-300 hover:bg-ink-deep sm:inline-flex group-data-[overlay=true]/header:bg-chalk group-data-[overlay=true]/header:text-ink group-data-[overlay=true]/header:hover:bg-stone group-data-[overlay=true]/header:focus-visible:outline-chalk"
          >
            {enquiryLabel}
            <ArrowIcon className="size-3 text-bronze group-data-[overlay=true]/header:text-bronze-text transition-transform duration-500 ease-editorial group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </a>
          <MobileMenu items={primaryNav} enquiryHref={enquiryHref} enquiryLabel={enquiryLabel} />
        </div>
      </div>
    </HeaderShell>
  );
}
