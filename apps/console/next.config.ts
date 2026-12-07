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
    return [{ source: "/:path*", headers: securityHeaders() }]
  },
}

export default config
