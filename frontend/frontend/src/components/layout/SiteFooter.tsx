import { contactEmail, copyrightYear, footerNav, placeholderLinks, privacyHref } from "@/content/site";
import { Wordmark } from "@/components/ui/Wordmark";
import { ArrowIcon } from "@/components/ui/ArrowIcon";

/** Shown for links that have no destination in this demonstration site. */
function Inactive({ children }: { children: string }) {
  return (
    <span
      className="cursor-default text-chalk/60"
      title="Not available in this demonstration"
    >
      {children}
      <span className="sr-only"> (not available in this demonstration)</span>
    </span>
  );
}

export function SiteFooter() {
  return (
    <footer className="bg-ink text-chalk">
      <div className="mx-auto w-full max-w-[90rem] px-6 pt-20 sm:px-10 lg:px-16 lg:pt-24">
        <div className="grid gap-14 sm:grid-cols-2 lg:grid-cols-12 lg:gap-6">
          <div className="sm:col-span-2 lg:col-span-6">
            <Wordmark size="lg" tone="chalk" />
            <p className="mt-6 text-[0.875rem] text-chalk/80">
              Exceptional homes. Remarkable lives.
            </p>
          </div>

          <nav aria-labelledby="footer-explore" className="lg:col-span-2 lg:col-start-8">
            <h2 id="footer-explore" className="eyebrow text-taupe">
              Explore
            </h2>
            <ul className="mt-6 space-y-3 text-[0.9375rem]">
              {footerNav.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className="-my-1.5 inline-block py-1.5 underline-offset-[6px] hover:underline">
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="lg:col-span-3 lg:col-start-10">
            <h2 className="eyebrow text-taupe">Get in touch</h2>
            <ul className="mt-6 space-y-3 text-[0.9375rem]">
              <li>
                <a
                  href={`mailto:${contactEmail}`}
                  className="-my-1.5 inline-block break-all py-1.5 underline-offset-[6px] hover:underline"
                >
                  {contactEmail}
                </a>
                <p className="mt-1.5 text-[0.75rem] text-chalk/75">
                  Demonstration address, not monitored
                </p>
              </li>
              <li className="flex flex-wrap gap-x-6 gap-y-3">
                {placeholderLinks.social.map((label) => (
                  <Inactive key={label}>{label}</Inactive>
                ))}
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-20 flex flex-col gap-6 border-t border-chalk/15 pb-28 pt-8 text-[0.75rem] md:pb-8 md:pr-36 lg:pr-32 text-chalk/75 md:flex-row md:items-center md:justify-between">
          <p>
            © {copyrightYear} Nova Properties. A demonstration website: all
            properties and prices are fictional.
          </p>
          <ul className="flex flex-wrap items-center gap-x-8 gap-y-3">
            <li>
              <a href={privacyHref} className="-my-2 inline-block py-2 underline-offset-[6px] hover:underline">
                Privacy
              </a>
            </li>
            {placeholderLinks.legal.map((label) => (
              <li key={label}>
                <Inactive>{label}</Inactive>
              </li>
            ))}
            <li>
              <a href="#top" className="group -my-2 inline-flex items-center gap-1.5 py-2 text-chalk underline-offset-[6px] hover:underline">
                Back to top
                <ArrowIcon className="size-3 -rotate-45 transition-transform duration-500 ease-editorial group-hover:-translate-y-0.5" />
              </a>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
