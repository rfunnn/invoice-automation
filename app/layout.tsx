import type { Metadata, Viewport } from "next";
import "@fontsource-variable/figtree";
import "./globals.css";

// Every page reads live data, so nothing is prerendered at build time.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Istiadat Photobooth", description: "Check your date and book Istiadat Photobooth." };
export const viewport: Viewport = { themeColor: "#0a5c66" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
