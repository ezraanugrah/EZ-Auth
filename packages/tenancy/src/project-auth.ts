/**
 * The tenant runtime: one Better Auth instance per project (docs/ARCHITECTURE.md §4.2).
 *
 * Each instance has its own base path (`/p/<ref>`, also its OIDC issuer), its own secret derived from the
 * master secret, its own cookies (name prefix and path), its own signing keys (jwt plugin, RS256) and a
 * database adapter scoped to the project. Instances are cached per warm process by
 * `<project id>:<config version>`; the cache is an optimisation only.
 */
import { oauthProvider } from "@better-auth/oauth-provider"
import { deriveSecret, newId, randomToken, safeEqual } from "@ezauth/crypto"
import { hashPassword, verifyPassword } from "@ezauth/crypto/password"
import { type IdentityDatabase, identityAuthSchema } from "@ezauth/db"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { jwt } from "better-auth/plugins"
import { projectRateLimitStorage } from "./rate-limit.ts"
import { type AdapterFactory, scopedAdapter } from "./scoped-adapter.ts"
import type { Brand, Methods } from "./settings.ts"
import { tenancyPlugin } from "./tenancy-plugin.ts"

/** What the runtime needs to know about a project (loaded from `console.project` and its settings). */
export interface TenantProject {
  id: string
  ref: string
  name: string
  configVersion: number
  /** Development projects also accept http redirect URIs on loopback hosts (localhost, 127.0.0.1, [::1]). */
  environment: "development" | "production"
  /** Which sign-in methods are on (`project_settings.methods`). */
  methods: Methods
  /** What the hosted pages show (`project_settings.brand`); the runtime itself does not use it. */
  brand: Brand
  /** Session lifetime in seconds. */
  sessionTtl: number
  /** OAuth refresh token lifetime in seconds. */
  refreshTtl: number
}

/** How long a project's verification and reset links work. The emails say so. */
export const PROJECT_EMAIL_LINK_MINUTES = 60

export interface EmailMessage {
  kind: "verify-email" | "reset-password"
  to: string
  /** A bearer secret: it only ever goes in the email itself (and the local development mailbox). */
  url: string
  projectRef: string
  /** Who the email is from, as the end user knows it. */
  projectName: string
  expiresInMinutes: number
}

export interface TenantRuntimeOptions {
  /** From `identityDatabase(pool)`: Better Auth's joins run through its relations, scoped by project. */
  db: IdentityDatabase
  /** Origin of the hosted auth app, e.g. `https://auth.example.com`. Issuers are `<authUrl>/p/<ref>`. */
  authUrl: string
  /** EZAUTH_SECRET: per-project secrets are derived from it. */
  masterSecret: string
  sendEmail: (message: EmailMessage) => Promise<void>
  /**
   * Runs emails after the answer is sent (`waitUntil` on Vercel), so how long the mail server takes never
   * shows in response times (no account enumeration by timing). Without it, emails are awaited.
   */
  backgroundTasks?: (task: Promise<unknown>) => void
  loadProject: (ref: string) => Promise<TenantProject | null>
  /** Wraps the scoped adapter (tests record every call with it). */
  instrumentAdapter?: (factory: AdapterFactory, project: TenantProject) => AdapterFactory
  /** Built instances kept per process. */
  cacheSize?: number
}

/** Client metadata accepted when a developer creates an OAuth application (RFC 7591 names). */
export interface OAuthClientInput {
  client_name: string
  redirect_uris: string[]
  post_logout_redirect_uris?: string[]
  token_endpoint_auth_method?: "client_secret_basic" | "client_secret_post" | "none"
  grant_types?: Array<"authorization_code" | "refresh_token">
}

export const projectBasePath = (ref: string) => `/p/${ref}`

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])

function createAuth(options: TenantRuntimeOptions, project: TenantProject, provisioningToken: string) {
  const basePath = projectBasePath(project.ref)
  let database = scopedAdapter(
    drizzleAdapter(options.db, { provider: "pg", schema: identityAuthSchema }) as AdapterFactory,
    project.id,
  )
  if (options.instrumentAdapter) database = options.instrumentAdapter(database, project)
  const email = (kind: EmailMessage["kind"], to: string, url: string) =>
    options.sendEmail({
      kind,
      to,
      url,
      projectRef: project.ref,
      projectName: project.name,
      expiresInMinutes: PROJECT_EMAIL_LINK_MINUTES,
    })

  return betterAuth({
    appName: project.name,
    baseURL: options.authUrl,
    basePath,
    secret: deriveSecret(options.masterSecret, project.id, "better-auth-secret:v1"),
    database,
    trustedOrigins: [options.authUrl],
    emailAndPassword: {
      enabled: project.methods.password,
      requireEmailVerification: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: PROJECT_EMAIL_LINK_MINUTES * 60,
      password: { hash: hashPassword, verify: ({ hash, password }) => verifyPassword(hash, password) },
      sendResetPassword: ({ user, url }) => email("reset-password", user.email, url),
    },
    emailVerification: {
      sendOnSignUp: true,
      expiresIn: PROJECT_EMAIL_LINK_MINUTES * 60,
      // The verification link signs the user in, so the hosted pages can return them to the application
      // that sent them (Roadmap 4.2).
      autoSignInAfterVerification: true,
      sendVerificationEmail: ({ user, url }) => email("verify-email", user.email, url),
    },
    session: { expiresIn: project.sessionTtl },
    plugins: [
      tenancyPlugin(),
      jwt({ jwks: { keyPairConfig: { alg: "RS256", modulusLength: 2048 } } }),
      oauthProvider({
        loginPage: `${basePath}/sign-in`,
        consentPage: `${basePath}/consent`,
        // OIDC profile (docs/ARCHITECTURE.md §5). PKCE is required for every client by default
        // (`requirePKCE ?? true`) and S256 is the only method; registration cannot turn it off.
        grantTypes: ["authorization_code", "refresh_token"],
        accessTokenExpiresIn: 15 * 60,
        idTokenExpiresIn: 60 * 60,
        codeExpiresIn: 60,
        refreshTokenExpiresIn: project.refreshTtl,
        // Any reuse of a rotated refresh token is a replay: the token family is revoked.
        refreshTokenReuseInterval: 0,
        // Standard claims for the granted scopes go in the ID token as well as UserInfo: clients such as
        // Auth.js read the profile from the ID token.
        customIdTokenClaims: ({ user, scopes }) => ({
          ...(scopes.includes("email") ? { email: user.email, email_verified: user.emailVerified } : {}),
          ...(scopes.includes("profile") ? { name: user.name, picture: user.image ?? undefined } : {}),
        }),
        // End users never manage OAuth clients or resources: without these the plugin lets any signed-in
        // user of the project create, list, update and delete clients.
        clientPrivileges: () => false,
        // A developer testing locally runs their app on http://localhost. Only development projects accept
        // http, and only on loopback hosts, where the code never crosses a network (RFC 8252 §8.3). The
        // provider still requires an exact match, port included. Production projects are https only.
        allowInsecureRedirectUri: (url) =>
          project.environment === "development" && LOOPBACK_HOSTS.has(url.hostname),
        resourcePrivileges: () => false,
        // Clients are created by developers in the console, through RFC 7591 protected registration with an
        // initial access token that exists only inside this process (`createOAuthClient` below). Open and
        // session-backed registration stay refused.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: false,
        validateInitialAccessToken: ({ initialAccessToken }) =>
          safeEqual(initialAccessToken, provisioningToken) ? { referenceId: project.id } : false,
      }),
    ],
    // Per IP and per project (Security §3.6), counted in identity.rate_limit: serverless instances share no
    // memory. Per-email limits come later.
    rateLimit: {
      enabled: true,
      customStorage: projectRateLimitStorage(options.db, project.id),
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 3600, max: 5 },
        "/request-password-reset": { window: 3600, max: 5 },
        "/send-verification-email": { window: 3600, max: 5 },
        "/reset-password": { window: 3600, max: 10 },
      },
    },
    advanced: {
      cookiePrefix: `ez_${project.ref}`,
      defaultCookieAttributes: { path: basePath },
      // Joins run as one statement through the composite relations in @ezauth/db, so the joined rows are
      // filtered by project in SQL. Without this the adapter fetches them with a second, unscoped lookup.
      database: { generateId: () => newId(), joins: true },
      backgroundTasks: options.backgroundTasks ? { handler: options.backgroundTasks } : undefined,
    },
    telemetry: { enabled: false },
  })
}

/** A project's auth instance and the server-side operations the console needs on it. */
export function buildProjectAuth(options: TenantRuntimeOptions, project: TenantProject) {
  const provisioningToken = randomToken()
  const auth = createAuth(options, project, provisioningToken)
  return {
    project,
    auth,
    issuer: `${options.authUrl}${projectBasePath(project.ref)}`,
    /**
     * Creates an OAuth application owned by the project. The client secret is returned once.
     *
     * Applications created in the console are the project's own (first party, Architecture §5): they skip
     * the consent screen (`prompt=consent` still shows it) and may use RP-initiated logout. Registration
     * cannot set either flag (RFC 7591 metadata), so they are set right after it, through the instance's
     * scoped adapter.
     */
    async createOAuthClient(metadata: OAuthClientInput) {
      const client = await auth.api.registerOAuthClient({
        body: metadata,
        headers: new Headers({ authorization: `Bearer ${provisioningToken}` }),
      })
      const context = await auth.$context
      const updated = await context.adapter.update({
        model: "oauthClient",
        where: [{ field: "clientId", value: client.client_id }],
        update: { skipConsent: true, enableEndSession: true },
      })
      if (!updated) throw new Error("The new OAuth application could not be marked as first party")
      return client
    },
    /** The name an application registered with, for "to continue to <application>"; null if unknown. */
    async applicationName(clientId: string): Promise<string | null> {
      if (!clientId) return null
      const context = await auth.$context
      const client = await context.adapter.findOne<{ name?: string | null; disabled?: boolean | null }>({
        model: "oauthClient",
        where: [{ field: "clientId", value: clientId }],
      })
      return client && !client.disabled ? (client.name ?? null) : null
    },
  }
}

export type ProjectAuth = ReturnType<typeof buildProjectAuth>

export type TenantRuntime = ReturnType<typeof createTenantRuntime>

/** Resolves a project ref to its auth instance, building it on first use and after settings change. */
export function createTenantRuntime(options: TenantRuntimeOptions) {
  const cache = new Map<string, ProjectAuth>()
  const limit = options.cacheSize ?? 50

  return {
    async projectAuth(ref: string): Promise<ProjectAuth | null> {
      const project = await options.loadProject(ref)
      if (!project) return null
      const key = `${project.id}:${project.configVersion}`
      const cached = cache.get(key)
      if (cached) {
        // Move to the end: the map's order is the least-recently-used order.
        cache.delete(key)
        cache.set(key, cached)
        return cached
      }
      for (const old of cache.keys()) if (old.startsWith(`${project.id}:`)) cache.delete(old)
      const built = buildProjectAuth(options, project)
      cache.set(key, built)
      while (cache.size > limit) {
        const oldest = cache.keys().next().value
        if (oldest === undefined) break
        cache.delete(oldest)
      }
      return built
    },
    /** Instances currently cached (for tests and diagnostics). */
    get size() {
      return cache.size
    },
  }
}
