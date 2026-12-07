// Plain JavaScript so next.config.ts can import it without a build step.

/**
 * Security headers sent by both apps on every response (docs/SECURITY.md §3.5).
 * The Content-Security-Policy with per-request nonces is added by each app's proxy.ts.
 * @returns {{ key: string, value: string }[]}
 */
export function securityHeaders() {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  ]
}
