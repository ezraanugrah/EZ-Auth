/** Copy-ready configuration for a developer's app (Roadmap 3.5). Secrets appear only where given. */

export function envSnippet(issuer: string, clientId: string, clientSecret?: string | null): string {
  const lines = [`EZAUTH_ISSUER=${issuer}`, `EZAUTH_CLIENT_ID=${clientId}`]
  if (clientSecret !== null)
    lines.push(`EZAUTH_CLIENT_SECRET=${clientSecret ?? "<shown once when the application was created>"}`)
  return lines.join("\n")
}

/** An Auth.js (next-auth v5) provider that signs in through the project, with PKCE and state checks. */
export const authJsSnippet = `// auth.ts
import NextAuth from "next-auth"

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    {
      id: "ezauth",
      name: "EZ Auth",
      type: "oidc",
      issuer: process.env.EZAUTH_ISSUER,
      clientId: process.env.EZAUTH_CLIENT_ID,
      clientSecret: process.env.EZAUTH_CLIENT_SECRET,
      checks: ["pkce", "state"],
    },
  ],
})`

/** The redirect URI Auth.js uses for the provider above. */
export const authJsCallbackPath = "/api/auth/callback/ezauth"
