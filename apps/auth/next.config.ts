import { securityHeaders } from "@ezauth/config/headers"
import type { NextConfig } from "next"

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: [
    "@ezauth/ui",
    "@ezauth/config",
    "@ezauth/crypto",
    "@ezauth/db",
    "@ezauth/email",
    "@ezauth/tenancy",
  ],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders() },
      // Project pages and endpoints (Security §3.5): their URLs carry signed authorization requests, codes
      // and tokens, so no Referer leaves them, and nothing is cached.
      {
        source: "/p/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
    ]
  },
}

export default config
