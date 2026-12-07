import { securityHeaders } from "@ezauth/config/headers"
import type { NextConfig } from "next"

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@ezauth/ui"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders() }]
  },
}

export default config
