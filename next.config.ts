import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["pg", "@react-pdf/renderer"],
  // Receipts are uploaded through a server action (8 MB limit enforced in lib/receipts.ts).
  experimental: { serverActions: { bodySizeLimit: "9mb" } },
  // Links sent before the booking page moved to / and sign-in moved to /admin.
  async redirects() {
    return [{ source: "/book", destination: "/", permanent: false }, { source: "/login", destination: "/admin", permanent: false }];
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    }, {
      source: "/:area(b|i|admin|login)/:path*",
      headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
    }];
  },
};
export default config;
