import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { MadinaWidget } from "@/components/madina/madina-widget";
import "@/components/madina/madina.css";
import { VisitTracker } from "@/components/tracking/visit-tracker";
import { MetaPixel } from "@/components/tracking/meta-pixel";
import { GoogleAnalytics } from "@/components/tracking/google-analytics";
import "@/components/tracking/tracking.css";
import { SITE_URL } from "@/lib/site-url";
import { Reveal } from "@/components/ui/reveal";

const inter = Inter({ variable: "--font-inter", subsets: ["latin", "cyrillic"] });
// Kunduzgi / Tungi from the bk-theme cookie, set before the first paint (no flash, and the pages stay static).
const THEME_SCRIPT = `try{if(/(?:^|; )bk-theme=light/.test(document.cookie))document.documentElement.dataset.theme="light"}catch(e){}`;
export const metadata: Metadata = { metadataBase: new URL(SITE_URL), title: "BUYUK KARAVAN — Sanoat sovutish tizimlari", description: "−40°C dan +5°C gacha professional sovutish yechimlari." };
export const viewport: Viewport = { themeColor: "#0A0A0B", colorScheme: "dark light" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="uz" className={inter.variable} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}/><noscript><style>{".rv{opacity:1;transform:none}.bar i{transform:scaleX(var(--w,0))}"}</style></noscript></head><body>{children}<MadinaWidget/><VisitTracker/><MetaPixel/><GoogleAnalytics/><Reveal/></body></html>; }
