import { contactEmail } from "@/content/site";
import { properties } from "@/content/properties";
import { ScrollReveal } from "@/components/motion/ScrollReveal";
import { ArrowIcon } from "@/components/ui/ArrowIcon";
import { EnquiryForm } from "./EnquiryForm";

export function Enquiry() {
  return (
    <ScrollReveal
      id="enquiry"
      aria-labelledby="enquiry-title"
      className="mx-auto w-full max-w-[90rem] scroll-mt-8 px-6 py-28 sm:px-10 lg:px-16 lg:py-40"
    >
      <div className="grid gap-16 lg:grid-cols-12 lg:gap-6">
        <div className="lg:col-span-5">
          <p data-animate="fade" className="eyebrow text-muted">
            A conversation worth having
          </p>
          <h2
            id="enquiry-title"
            data-animate="fade"
            className="mt-6 font-display text-heading font-medium text-forest"
          >
            Your next chapter <span className="lg:block">starts <em className="italic">here.</em></span>
          </h2>
          <p
            data-animate="fade"
            className="mt-8 max-w-[24rem] text-[0.9375rem] leading-relaxed text-muted"
          >
            Whether you’re finding your next home or considering a sale, we’d
            love to hear what you have in mind.
          </p>
          <a
            href={`mailto:${contactEmail}`}
            data-animate="fade"
            className="group mt-10 inline-flex items-center gap-2.5 text-[1rem] text-ink underline-offset-[6px] hover:underline"
          >
            {contactEmail}
            <ArrowIcon className="size-3.5 transition-transform duration-500 ease-editorial group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </a>
          <p data-animate="fade" className="eyebrow mt-3 text-[0.5625rem] text-muted">
            Demonstration address · not monitored
          </p>
        </div>

        <div className="lg:col-span-6 lg:col-start-7 xl:col-span-5 xl:col-start-8">
          <p
            data-animate="fade"
            className="font-display text-lede text-ink"
          >
            Thoughtful advice. A personal introduction.{" "}
            <span className="sm:block">Let’s begin with you.</span>
          </p>
          <div data-animate="fade" className="mt-10">
            {/* The listings on this page, from the canonical catalogue. */}
            <EnquiryForm listings={properties.map((p) => ({ value: p.slug, label: p.name }))} />
          </div>
        </div>
      </div>
    </ScrollReveal>
  );
}
