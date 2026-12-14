import type { Metadata, Viewport } from "next";
import "@fontsource-variable/open-sans";
import "@fontsource-variable/bodoni-moda";
import "./globals.css";

// Every page reads live data, so nothing is prerendered at build time.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Istiadat Photobooth", description: "Check your date and book Istiadat Photobooth." };
export const viewport: Viewport = { themeColor: "#fffff4" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
