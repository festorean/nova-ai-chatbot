import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy notice — NOVA Properties",
  description: "What this demonstration site does with the details you give it.",
};

/*
 * States only what the site does today. Update it whenever that changes: what
 * the forms collect, where enquiries are stored, the AI provider, or how long
 * anything is kept.
 */
const sections: { title: string; paragraphs: string[] }[] = [
  {
    title: "A demonstration site",
    paragraphs: [
      "Nova Properties is a demonstration. Its properties and prices are fictional, and its email address is not monitored. If you are only trying the site, please don’t enter personal details you would rather not have stored.",
    ],
  },
  {
    title: "What you send us",
    paragraphs: [
      "When you submit an enquiry, a viewing request or a request to talk to a person, we store the details in that form: your name and email address, the property or kind of place you’re interested in, and any phone number, buying or renting choice, timeline, location, budget, viewing time or message you give. We also store a reference, the date, a status, that you agreed, and which wording you agreed to.",
      "A form is stored only after you tick the box to agree and send it. We never ask for passwords, payment details or identity documents.",
    ],
  },
  {
    title: "How it is used and stored",
    paragraphs: [
      "The details are used to handle that enquiry and may be read by the person who looks after this demonstration. Fixed rules give each enquiry a priority from the kind of request, whether you chose a property, your timeline and any viewing date. Your budget and what you write play no part, and no AI decides it. They may add a status and notes. Your details are kept in a Google Sheets spreadsheet that isn’t open to the public, so Google stores them on our behalf.",
      "Stored enquiries are deleted by hand; no automatic deletion period has been set. Because there is no monitored contact address yet, a request to see, correct or delete your details can’t be taken through this site.",
    ],
  },
  {
    title: "The chat assistant",
    paragraphs: [
      "What you type to Nova is sent to Groq, the company that runs the AI model, to write each reply. That includes any contact details you choose to type, so please use the forms for those instead: what you enter in a form is not sent to Groq. Groq handles what it receives under its own terms.",
      "Our server keeps the conversation in memory so Nova can follow it. After 30 minutes without a message it is no longer used, and it is cleared the next time anyone uses the chat or when the server restarts. Nova can prepare a form but can’t send it, notify anyone, or agree to anything, for you. When you send a form from the chat, the conversation keeps a note of what kind of request it was, the property and its reference, and that note goes to Groq with your later messages.",
    ],
  },
  {
    title: "Preventing misuse",
    paragraphs: [
      "To limit repeated requests, our server makes a scrambled code from your network address and keeps it in memory with the times of your recent requests. It is never added to your enquiry, and is cleared when the server restarts.",
    ],
  },
];

export default function Privacy() {
  return (
    <main id="main" className="mx-auto w-full max-w-[90rem] px-6 py-28 sm:px-10 lg:px-16 lg:py-40">
      <div className="grid gap-16 lg:grid-cols-12 lg:gap-6">
        <div className="lg:col-span-5">
          <p className="eyebrow text-bronze-text">Your details</p>
          <h1 className="mt-6 font-display text-heading font-normal text-ink">Privacy notice</h1>
        </div>
        <div className="lg:col-span-6 lg:col-start-7">
          {sections.map(({ title, paragraphs }) => (
            <section key={title} className="mb-10 border-t border-rule pt-8 last:mb-0">
              <h2 className="font-display text-title font-medium text-ink">{title}</h2>
              {paragraphs.map((text) => (
                <p key={text} className="mt-4 text-[0.9375rem] leading-relaxed text-muted">
                  {text}
                </p>
              ))}
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
