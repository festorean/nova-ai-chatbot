import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, DM_Sans } from "next/font/google";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { ChatAssistant } from "@/components/chat/ChatAssistant";
import "./globals.css";

const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  // 600 is for display text at 40px and below, where lighter weights'
  // hairlines (e.g. the H crossbar) fall under one device pixel at 1x.
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  display: "swap",
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "NOVA Properties — Find a place beyond ordinary",
  description:
    "A considered collection of exceptional homes, for the way you want to live. Demonstration site: listings and prices are fictional.",
};

export const viewport: Viewport = {
  themeColor: "#f6f5f0",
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
      className={`${cormorant.variable} ${dmSans.variable} antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: motionGate }} />
      </head>
      <body className="min-h-dvh bg-ivory text-ink">
        <a
          href="#main"
          className="eyebrow sr-only z-50 bg-forest px-4 py-3 text-ivory focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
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
