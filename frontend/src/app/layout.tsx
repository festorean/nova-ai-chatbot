import type { Metadata, Viewport } from "next";
import { Bodoni_Moda, Manrope } from "next/font/google";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { ChatAssistant } from "@/components/chat/ChatAssistant";
import "./globals.css";

// Editorial headings. Variable, with the optical-size axis so hairlines
// stay fine at display sizes and sturdier at small ones.
const bodoni = Bodoni_Moda({
  variable: "--font-bodoni",
  subsets: ["latin"],
  axes: ["opsz"],
  style: ["normal", "italic"],
  display: "swap",
});

// Body copy, navigation, buttons and interface text.
const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "NOVA Properties — Find a place beyond ordinary",
  description:
    "A considered collection of exceptional homes, for the way you want to live. Demonstration site: listings and prices are fictional.",
};

export const viewport: Viewport = {
  themeColor: "#faf9f6",
};

/*
 * Runs before first paint. Adds `.motion` only when the visitor has not
 * requested reduced motion, so entrance animations never flash content
 * in and out, and never hide content when JavaScript is unavailable.
 */
const motionGate = `try{if(!matchMedia('(prefers-reduced-motion: reduce)').matches){document.documentElement.classList.add('motion')}}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${bodoni.variable} ${manrope.variable} antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: motionGate }} />
      </head>
      <body className="min-h-dvh bg-chalk text-ink">
        <a
          href="#main"
          className="eyebrow sr-only z-50 bg-ink px-4 py-3 text-chalk focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        >
          Skip to content
        </a>
        <SiteHeader />
        {children}
        <SiteFooter />
        <ChatAssistant />
      </body>
    </html>
  );
}
