/**
 * The console's own Better Auth instance: developers signing in to EZ Auth (Roadmap 2.1, ADR 013).
 * An ordinary single-tenant setup on the `console` tables. Project instances are built only by
 * `packages/tenancy`.
 */
import { deriveSecret, newId } from "@ezauth/crypto"
import { hashPassword, verifyPassword } from "@ezauth/crypto/password"
import { consoleAuthSchema, type Database } from "@ezauth/db"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"

export interface ConsoleEmail {
  kind: "verify-email" | "reset-password"
  to: string
  /** A bearer link: never logged in production. */
  url: string
}

export interface ConsoleAuthOptions {
  db: Database
  /** The console's public origin, for example https://ezauth-console.vercel.app. */
  baseURL: string
  /** `EZAUTH_SECRET`. The console's Better Auth secret is derived from it (salt "console"). */
  masterSecret: string
  sendEmail: (message: ConsoleEmail) => Promise<void>
  /** The owner's GitHub OAuth app. Without it, GitHub sign-in is off. */
  github?: { clientId: string; clientSecret: string }
  /** Rate limits (Security §3.6). On by default in production only, so local runs and tests are not throttled. */
  rateLimit?: boolean
  /**
   * Runs emails after the answer is sent (`waitUntil` on Vercel), so that how long the mail server takes
   * never shows in response times (no account enumeration by timing). Without it, emails are awaited.
   */
  backgroundTasks?: (task: Promise<unknown>) => void
}

/** Cookie name prefix. On HTTPS it gets `__Host-`: Secure, Path=/ and no Domain, so subdomains cannot set it. */
export const CONSOLE_COOKIE_PREFIX = "ez_console"

const HOUR = 60 * 60
const DAY = 24 * HOUR

/** How long verification and reset links work. The emails say so. */
export const EMAIL_LINK_MINUTES = 60

/** Pages of the console app that the auth flows send people to. */
export const consolePaths = {
  signIn: "/sign-in",
  afterSignIn: "/dashboard",
  verifyEmail: "/verify-email",
  resetPassword: "/reset-password",
} as const

/** GitHub sign-in does not need GitHub's tokens afterwards, so they are never stored. */
function withoutProviderTokens<T extends Record<string, unknown>>(account: T): T {
  return { ...account, accessToken: null, refreshToken: null, idToken: null }
}

export function createConsoleAuth(options: ConsoleAuthOptions) {
  const origin = new URL(options.baseURL).origin
  const secure = origin.startsWith("https://")
  return betterAuth({
    appName: "EZ Auth",
    baseURL: origin,
    basePath: "/api/auth",
    secret: deriveSecret(options.masterSecret, "console", "better-auth-secret:v1"),
    trustedOrigins: [origin],
    database: drizzleAdapter(options.db, { provider: "pg", schema: consoleAuthSchema }),
    emailAndPassword: {
      enabled: true,
      // Also makes a sign-up with a known email answer like a new one (no account enumeration).
      requireEmailVerification: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: EMAIL_LINK_MINUTES * 60,
      password: {
        hash: hashPassword,
        verify: ({ hash, password }) => verifyPassword(hash, password),
      },
      sendResetPassword: async ({ user, url }) => {
        await options.sendEmail({ kind: "reset-password", to: user.email, url })
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: EMAIL_LINK_MINUTES * 60,
      sendVerificationEmail: async ({ user, url }) => {
        await options.sendEmail({ kind: "verify-email", to: user.email, url })
      },
    },
    socialProviders: options.github
      ? { github: { clientId: options.github.clientId, clientSecret: options.github.clientSecret } }
      : {},
    account: {
      // GitHub links to an existing account only when both emails are verified (Better Auth's default for
      // `requireLocalEmailVerified`, stated here because it blocks pre-registration account takeover).
      accountLinking: { enabled: true, requireLocalEmailVerified: true },
    },
    databaseHooks: {
      account: {
        create: { before: async (account) => ({ data: withoutProviderTokens(account) }) },
        update: { before: async (account) => ({ data: withoutProviderTokens(account) }) },
      },
    },
    session: { expiresIn: 7 * DAY, updateAge: DAY },
    rateLimit: {
      enabled: options.rateLimit ?? process.env.NODE_ENV === "production",
      // Serverless instances share no memory: counters live in console.rate_limit.
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-in/social": { window: 60, max: 10 },
        "/sign-up/email": { window: HOUR, max: 5 },
        "/request-password-reset": { window: HOUR, max: 5 },
        "/send-verification-email": { window: HOUR, max: 5 },
        "/reset-password": { window: HOUR, max: 10 },
      },
    },
    // OAuth errors (for example a GitHub email that matches an unverified account) land on the sign-in page.
    onAPIError: { errorURL: `${origin}${consolePaths.signIn}` },
    advanced: {
      // Better Auth would prefix `__Secure-`; the console wants `__Host-`, so the prefix is set here.
      useSecureCookies: false,
      cookiePrefix: secure ? `__Host-${CONSOLE_COOKIE_PREFIX}` : CONSOLE_COOKIE_PREFIX,
      defaultCookieAttributes: { secure, path: "/", sameSite: "lax", httpOnly: true },
      database: { generateId: () => newId() },
      backgroundTasks: options.backgroundTasks ? { handler: options.backgroundTasks } : undefined,
    },
    telemetry: { enabled: false },
  })
}

export type ConsoleAuth = ReturnType<typeof createConsoleAuth>
