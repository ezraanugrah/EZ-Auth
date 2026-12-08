/**
 * Phase 1.4 spike evidence (docs/ARCHITECTURE.md §4.6, ADR 002): two projects served by one database and
 * one process, through the real tenant runtime and the real Better Auth instances.
 *
 * Needs TEST_DATABASE_URL (a `*_test` database; migrations are applied, nothing is dropped). Every
 * statement Drizzle sends is recorded, so the suite can check that each one touching `identity` names the
 * right project.
 */

import { Auth, type AuthConfig, customFetch as authjsFetch } from "@auth/core"
import { createSecretBox, newId } from "@ezauth/crypto"
import { hashPassword } from "@ezauth/crypto/password"
import { identityDatabase } from "@ezauth/db"
import { runMigrations } from "@ezauth/db/migrate"
import { consoleTables } from "@ezauth/db/schema"
import { eq, inArray } from "drizzle-orm"
import { createLocalJWKSet, decodeJwt, type JSONWebKeySet, jwtVerify } from "jose"
import * as oidc from "openid-client"
import pg from "pg"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { handleProjectRequest } from "./http.ts"
import {
  buildProjectAuth,
  createTenantRuntime,
  type EmailMessage,
  type ProjectAuth,
  projectLoader,
  socialCredentialsLoader,
  type TenantProject,
} from "./index.ts"
import { projectRateLimitStorage } from "./rate-limit.ts"
import type { Methods } from "./settings.ts"

const url = process.env.TEST_DATABASE_URL
if (!url && process.env.CI) throw new Error("TEST_DATABASE_URL must be set in CI")

const AUTH_URL = "https://auth.ezauth.test"
const REDIRECT = "https://app.example.test/callback"
const EMAIL = "same.person@example.com"

/**
 * The OAuth error code of an openid-client failure. A JSON error body carries it directly; a 401 with a
 * WWW-Authenticate challenge (client authentication failed) carries it in the response body.
 */
async function oauthError(failure: unknown) {
  if (failure instanceof oidc.ResponseBodyError) return failure.error
  if (failure instanceof oidc.WWWAuthenticateChallengeError) {
    const body = (await failure.response.json().catch(() => ({}))) as { error?: string }
    return body.error ?? `challenge:${failure.cause[0]?.scheme}`
  }
  throw failure
}

describe.skipIf(!url)("tenant runtime: two projects on one database", () => {
  const pool = new pg.Pool({ connectionString: url, max: 4 })
  const statements: Array<{ sql: string; params: unknown[] }> = []
  const db = identityDatabase(pool, {
    logger: { logQuery: (sql, params) => statements.push({ sql, params }) },
  })

  const mail: EmailMessage[] = []
  const projects = new Map<string, TenantProject>()
  const runtime = createTenantRuntime({
    db,
    authUrl: AUTH_URL,
    masterSecret: "test-master-secret-not-used-anywhere-else",
    sendEmail: async (message) => {
      mail.push(message)
    },
    loadProject: async (ref) => projects.get(ref) ?? null,
    // Stands in for the decrypted credentials (`socialCredentialsLoader` has its own test below).
    loadSocialCredentials: async (project) =>
      project.methods.github
        ? {
            github: {
              clientId: `github-client-${project.ref}`,
              clientSecret: `github-secret-${project.ref}`,
            },
          }
        : {},
  })

  const organizationId = `org_${newId()}`
  let a: ProjectAuth
  let b: ProjectAuth

  // Each request comes from its own address unless a test says otherwise, so rate limits stay out of the way.
  let address = 0
  const nextIp = () => `198.51.${Math.floor(++address / 250)}.${(address % 250) + 1}`

  interface CallOptions {
    method?: string
    body?: unknown
    cookie?: string
    ip?: string
    headers?: Record<string, string>
  }
  const call = (tenant: ProjectAuth, path: string, options: CallOptions = {}) => {
    const headers = new Headers({
      "x-forwarded-for": options.ip ?? nextIp(),
      origin: AUTH_URL,
      ...options.headers,
    })
    if (options.body !== undefined) headers.set("content-type", "application/json")
    if (options.cookie) headers.set("cookie", options.cookie)
    const target = path.startsWith("https://") ? path : `${tenant.issuer}${path}`
    return tenant.auth.handler(
      new Request(target, {
        method: options.method ?? (options.body === undefined ? "GET" : "POST"),
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        redirect: "manual",
      }),
    )
  }
  const cookiesOf = (response: Response) =>
    response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0])
      .join("; ")

  const verificationMail = (tenant: ProjectAuth, email: string) => {
    const message = mail.findLast(
      (m) => m.kind === "verify-email" && m.to === email && m.projectRef === tenant.project.ref,
    )
    if (!message) throw new Error(`no verification email for ${email} in ${tenant.project.ref}`)
    return message
  }

  const signUp = async (tenant: ProjectAuth, email: string, password: string) => {
    const response = await call(tenant, "/sign-up/email", { body: { email, password, name: "Same Person" } })
    expect(response.status).toBe(200)
    const body = (await response.json()) as { token: string | null; user: Record<string, unknown> }
    expect(body.token).toBeNull() // email verification comes first
    return body.user as { id: string; email: string }
  }
  const verify = async (tenant: ProjectAuth, email: string) => {
    const response = await call(tenant, verificationMail(tenant, email).url)
    expect(response.status).toBe(302)
    expect(response.headers.get("location")).toBe("/")
  }
  const signIn = (tenant: ProjectAuth, email: string, password: string, ip?: string) =>
    call(tenant, "/sign-in/email", { body: { email, password }, ip })

  /** Runs `work` and checks that every statement it sent to `identity` names `tenant`'s project only. */
  const expectScopedTo = async <T>(
    tenant: ProjectAuth,
    work: () => Promise<T>,
    other: ProjectAuth = tenant === a ? b : a,
  ) => {
    const from = statements.length
    const result = await work()
    const touched = statements.slice(from).filter((s) => /"identity"\.|\bidentity\./.test(s.sql))
    expect(touched.length).toBeGreaterThan(0)
    for (const statement of touched) {
      expect(statement.sql, statement.sql).toMatch(/project_id/)
      expect(statement.params, statement.sql).toContain(tenant.project.id)
      expect(statement.params, statement.sql).not.toContain(other.project.id)
    }
    return result
  }

  const PASSWORD_ONLY: Methods = { password: true, magicLink: false, github: false, google: false }

  const addProject = async (name: string, methods: Methods = PASSWORD_ONLY) => {
    const ref = `p_${newId().replaceAll("-", "").slice(-16)}`
    const [row] = await db
      .insert(consoleTables.project)
      .values({ ref, organizationId, name, slug: name.toLowerCase() })
      .returning()
    if (!row) throw new Error("project insert returned nothing")
    projects.set(ref, {
      id: row.id,
      ref,
      name,
      configVersion: row.configVersion,
      environment: "development",
      methods,
      brand: { logoUrl: null, color: null, theme: "auto" },
      sessionTtl: 7 * 24 * 3600,
      refreshTtl: 30 * 24 * 3600,
    })
    const tenant = await runtime.projectAuth(ref)
    if (!tenant) throw new Error("runtime did not resolve the new project")
    return tenant
  }

  beforeAll(async () => {
    const { rows } = await pool.query<{ db: string }>("select current_database() as db")
    if (!rows[0]?.db.endsWith("_test"))
      throw new Error(`Refusing to use "${rows[0]?.db}": not a *_test database`)
    await runMigrations(url as string)
    await db
      .insert(consoleTables.organization)
      .values({ id: organizationId, name: "Spike", slug: organizationId })
    a = await addProject("Alpha")
    b = await addProject("Bravo")
  })

  afterAll(async () => {
    const ids = [...projects.values()].map((project) => project.id)
    if (ids.length) await db.delete(consoleTables.project).where(inArray(consoleTables.project.id, ids))
    await db.delete(consoleTables.organization).where(eq(consoleTables.organization.id, organizationId))
    await pool.end()
  })

  describe("accounts", () => {
    let userA: { id: string }
    let userB: { id: string }

    it("lets the same email sign up separately in each project, each with its own password", async () => {
      userA = await expectScopedTo(a, () => signUp(a, EMAIL, "alpha-password-1"))
      userB = await expectScopedTo(b, () => signUp(b, EMAIL, "bravo-password-2"))
      expect(userA.id).not.toBe(userB.id)
      await verify(a, EMAIL)
      await verify(b, EMAIL)

      expect((await signIn(a, EMAIL, "alpha-password-1")).status).toBe(200)
      expect((await signIn(a, EMAIL, "bravo-password-2")).status).toBe(401)
      expect((await signIn(b, EMAIL, "bravo-password-2")).status).toBe(200)
      expect((await signIn(b, EMAIL, "alpha-password-1")).status).toBe(401)

      const { rows } = await pool.query<{ project_id: string; password: string }>(
        `select u.project_id, a.password from identity."user" u
         join identity.account a on a.project_id = u.project_id and a.user_id = u.id
         where u.email = $1 and u.project_id = any($2)`,
        [EMAIL, [a.project.id, b.project.id]],
      )
      expect(rows.map((row) => row.project_id).sort()).toEqual([a.project.id, b.project.id].sort())
      for (const row of rows) expect(row.password).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
    })

    it("accepts an email verification link only in the project that sent it", async () => {
      const email = "verify.once@example.com"
      await signUp(a, email, "alpha-password-1")
      await signUp(b, email, "bravo-password-2")
      const linkFromA = new URL(verificationMail(a, email).url)
      linkFromA.pathname = linkFromA.pathname.replace(a.project.ref, b.project.ref)

      const response = await call(b, linkFromA.toString())
      expect(response.headers.get("location") ?? "").toMatch(/error=/)
      const { rows } = await pool.query<{ project_id: string; email_verified: boolean }>(
        `select project_id, email_verified from identity."user" where email = $1 and project_id = any($2)`,
        [email, [a.project.id, b.project.id]],
      )
      expect(rows.every((row) => !row.email_verified)).toBe(true)
    })

    it("binds sessions and their cookies to one project", async () => {
      const response = await expectScopedTo(a, () => signIn(a, EMAIL, "alpha-password-1"))
      const [setCookie] = response.headers.getSetCookie()
      expect(setCookie).toMatch(new RegExp(`^__Secure-ez_${a.project.ref}\\.session_token=`))
      expect(setCookie).toMatch(new RegExp(`Path=/p/${a.project.ref}(;|$)`))
      expect(setCookie).toMatch(/HttpOnly/)
      expect(setCookie).toMatch(/Secure/)
      expect(setCookie).toMatch(/SameSite=Lax/)

      const cookie = cookiesOf(response)
      const own = (await (await call(a, "/get-session", { cookie })).json()) as {
        user: Record<string, unknown>
      }
      expect(own.user.email).toBe(EMAIL)
      expect(own.user).not.toHaveProperty("projectId")

      expect(await (await call(b, "/get-session", { cookie })).json()).toBeNull()
      // Even under project B's cookie name, project A's session token is refused.
      const renamed = cookie.replace(`ez_${a.project.ref}`, `ez_${b.project.ref}`)
      expect(await (await call(b, "/get-session", { cookie: renamed })).json()).toBeNull()
    })

    it("deletes users only inside their project", async () => {
      const contextA = await a.auth.$context
      await contextA.internalAdapter.deleteUser(userB.id) // B's user, through A's instance: no effect
      let { rows } = await pool.query(`select 1 from identity."user" where id = $1`, [userB.id])
      expect(rows).toHaveLength(1)

      await contextA.internalAdapter.deleteUser(userA.id)
      ;({ rows } = await pool.query(`select id from identity."user" where id = any($1)`, [
        [userA.id, userB.id],
      ]))
      expect(rows).toEqual([{ id: userB.id }])
      expect((await signIn(b, EMAIL, "bravo-password-2")).status).toBe(200)
      expect((await signIn(a, EMAIL, "alpha-password-1")).status).toBe(401)
    })
  })

  describe("OpenID Connect", () => {
    const password = "oidc-password-123"
    const email = "oidc.user@example.com"
    let cookieA: string
    let client: { client_id: string; client_secret?: string }
    let config: oidc.Configuration
    let jwks: { a: JSONWebKeySet; b: JSONWebKeySet }
    let tokens: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers
    let rotated: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers

    /** Clients (openid-client, Auth.js) reach the instances in process, through the tenant runtime. */
    const fetchViaRuntime = async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const target = input instanceof Request ? input.url : input.toString()
      const tenant = await runtime.projectAuth(new URL(target).pathname.split("/")[2] ?? "")
      if (!tenant) return new Response(null, { status: 404 })
      const headers = new Headers(input instanceof Request ? input.headers : init.headers)
      headers.set("x-forwarded-for", nextIp())
      const method = init.method ?? (input instanceof Request ? input.method : "GET")
      const body = init.body ?? (input instanceof Request && input.body ? await input.text() : undefined)
      return tenant.auth.handler(new Request(target, { method, headers, body, redirect: "manual" }))
    }
    const viaRuntime: oidc.CustomFetch = (target, options) => fetchViaRuntime(target, options as RequestInit)
    const discover = (tenant: ProjectAuth, registered = client) =>
      oidc.discovery(
        new URL(tenant.issuer),
        registered.client_id,
        undefined,
        oidc.ClientSecretBasic(registered.client_secret as string),
        {
          [oidc.customFetch]: viaRuntime,
        },
      )

    beforeAll(async () => {
      await signUp(a, email, password)
      await verify(a, email)
      cookieA = cookiesOf(await signIn(a, email, password))
      client = await a.createOAuthClient({
        client_name: "Spike app",
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: "client_secret_basic",
        grant_types: ["authorization_code", "refresh_token"],
      })
      jwks = {
        a: (await (await call(a, "/jwks")).json()) as JSONWebKeySet,
        b: (await (await call(b, "/jwks")).json()) as JSONWebKeySet,
      }
    })

    it("serves a discovery document and keys per project", async () => {
      for (const tenant of [a, b]) {
        const metadata = (await (await call(tenant, "/.well-known/openid-configuration")).json()) as Record<
          string,
          unknown
        >
        expect(metadata.issuer).toBe(tenant.issuer)
        expect(metadata.jwks_uri).toBe(`${tenant.issuer}/jwks`)
        expect(metadata.code_challenge_methods_supported).toEqual(["S256"])
        expect(metadata.response_types_supported).toEqual(["code"])
        expect(metadata.grant_types_supported).toEqual(["authorization_code", "refresh_token"])
        expect(metadata.revocation_endpoint).toBe(`${tenant.issuer}/oauth2/revoke`)
        expect(metadata.introspection_endpoint).toBe(`${tenant.issuer}/oauth2/introspect`)
        expect(metadata.end_session_endpoint).toBe(`${tenant.issuer}/oauth2/end-session`)
      }
      const kids = (set: JSONWebKeySet) => set.keys.map((key) => key.kid)
      expect(jwks.a.keys.every((key) => key.alg === "RS256")).toBe(true)
      expect(kids(jwks.a).some((kid) => kids(jwks.b).includes(kid))).toBe(false)
    })

    it("creates OAuth clients owned by the project, never by end users", async () => {
      const { rows } = await pool.query<{ project_id: string; reference_id: string; client_secret: string }>(
        `select project_id, reference_id, client_secret from identity.oauth_client where client_id = $1`,
        [client.client_id],
      )
      expect(rows).toHaveLength(1)
      expect(rows[0]?.project_id).toBe(a.project.id)
      expect(rows[0]?.reference_id).toBe(a.project.id)
      expect(rows[0]?.client_secret).not.toBe(client.client_secret) // stored hashed

      const attempt = { client_name: "Not allowed", redirect_uris: ["https://evil.example/cb"] }
      expect((await call(a, "/oauth2/register", { body: attempt })).status).toBe(401)
      expect((await call(a, "/oauth2/register", { body: attempt, cookie: cookieA })).status).toBe(401)
      expect((await call(a, "/oauth2/create-client", { body: attempt, cookie: cookieA })).status).toBe(401)
      const forged = { authorization: "Bearer not-the-provisioning-token" }
      expect((await call(a, "/oauth2/register", { body: attempt, headers: forged })).status).toBe(401)
    })

    it("completes authorization code + PKCE with openid-client against project A", async () => {
      config = await discover(a)
      const verifier = oidc.randomPKCECodeVerifier()
      const state = oidc.randomState()
      const nonce = oidc.randomNonce()
      const authorizationUrl = oidc.buildAuthorizationUrl(config, {
        redirect_uri: REDIRECT,
        scope: "openid profile email offline_access",
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
        state,
        nonce,
      })

      // Without a session the user is sent to the project's sign-in page.
      const anonymous = await call(a, authorizationUrl.href)
      expect(anonymous.status).toBe(302)
      expect(anonymous.headers.get("location")).toMatch(new RegExp(`^/p/${a.project.ref}/sign-in\\?`))

      // Applications created in the console are first party: no consent screen.
      const authorize = await call(a, authorizationUrl.href, { cookie: cookieA })
      expect(authorize.status).toBe(302)
      const callback = authorize.headers.get("location") ?? ""
      expect(callback.startsWith(`${REDIRECT}?`)).toBe(true)

      tokens = await oidc.authorizationCodeGrant(config, new URL(callback), {
        pkceCodeVerifier: verifier,
        expectedState: state,
        expectedNonce: nonce,
        idTokenExpected: true,
      })
      expect(tokens.token_type.toLowerCase()).toBe("bearer")
      expect(tokens.expires_in).toBe(900)
      expect(tokens.refresh_token).toBeTruthy()
      const claims = tokens.claims()
      expect(claims?.email).toBe(email)
      expect(claims?.email_verified).toBe(true)
    })

    it("hands the authorization request to the hosted pages and back (Roadmap 4.2)", async () => {
      const authorizationUrl = (extra: Record<string, string> = {}) =>
        oidc
          .buildAuthorizationUrl(config, {
            redirect_uri: REDIRECT,
            scope: "openid email",
            code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
            code_challenge_method: "S256",
            state: "hosted-state",
            ...extra,
          })
          .toString()

      // The sign-in page gets the request signed by the provider, and can ask for a fresh signature as JSON.
      const anonymous = await call(a, authorizationUrl())
      const signInPage = new URL(anonymous.headers.get("location") ?? "", AUTH_URL)
      expect(signInPage.pathname).toBe(`/p/${a.project.ref}/sign-in`)
      expect(signInPage.searchParams.get("sig")).toBeTruthy()
      const refreshed = await call(a, authorizationUrl(), { headers: { accept: "application/json" } })
      const fresh = (await refreshed.json()) as { redirect: boolean; url: string }
      expect(fresh.redirect).toBe(true)
      expect(new URL(fresh.url, AUTH_URL).pathname).toBe(`/p/${a.project.ref}/sign-in`)

      // Signing in from that page returns the application's redirect URI with a code, as JSON.
      const oauthQuery = signInPage.search.slice(1)
      const signedIn = await call(a, "/sign-in/email", { body: { email, password, oauth_query: oauthQuery } })
      expect(signedIn.status).toBe(200)
      const next = (await signedIn.json()) as { redirect: boolean; url: string }
      expect(next.redirect).toBe(true)
      const code = new URL(next.url)
      expect(`${code.origin}${code.pathname}`).toBe(REDIRECT)
      expect(code.searchParams.get("code")).toBeTruthy()
      expect(code.searchParams.get("state")).toBe("hosted-state")

      // The signature lasts as long as an authorization code (60 s): later the page must ask for a new one.
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61_000 })
      try {
        const late = await call(a, "/sign-in/email", { body: { email, password, oauth_query: oauthQuery } })
        expect(late.status).toBe(400)
        expect(((await late.json()) as { error?: string }).error).toBe("invalid_signature")
      } finally {
        vi.useRealTimers()
      }

      // First-party applications skip consent, but prompt=consent still shows the consent page.
      const forced = await call(a, authorizationUrl({ prompt: "consent" }), { cookie: cookieA })
      const consentPage = new URL(forced.headers.get("location") ?? "", AUTH_URL)
      expect(consentPage.pathname).toBe(`/p/${a.project.ref}/consent`)
      const consent = await call(a, "/oauth2/consent", {
        body: { accept: true, oauth_query: consentPage.search.slice(1) },
        cookie: cookieA,
      })
      const { url: afterConsent } = (await consent.json()) as { url: string }
      expect(afterConsent.startsWith(`${REDIRECT}?`)).toBe(true)
    })

    it("signs ID tokens with project A's keys only", async () => {
      const idToken = tokens.id_token as string
      const options = { issuer: a.issuer, audience: client.client_id, algorithms: ["RS256"] }
      const { payload, protectedHeader } = await jwtVerify(idToken, createLocalJWKSet(jwks.a), options)
      expect(protectedHeader.alg).toBe("RS256")
      expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(3600)
      await expect(jwtVerify(idToken, createLocalJWKSet(jwks.b), options)).rejects.toThrow()
      await expect(
        jwtVerify(idToken, createLocalJWKSet(jwks.a), { ...options, issuer: b.issuer }),
      ).rejects.toThrow()
    })

    it("serves UserInfo and rotates refresh tokens, revoking the family on reuse", async () => {
      const subject = decodeJwt(tokens.id_token as string).sub as string
      const info = await oidc.fetchUserInfo(config, tokens.access_token, subject)
      expect(info.email).toBe(email)

      rotated = await oidc.refreshTokenGrant(config, tokens.refresh_token as string)
      expect(rotated.refresh_token).toBeTruthy()
      expect(rotated.refresh_token).not.toBe(tokens.refresh_token)
      expect((await oidc.fetchUserInfo(config, rotated.access_token, subject)).email).toBe(email)

      const replay = await oidc.refreshTokenGrant(config, tokens.refresh_token as string).catch((e) => e)
      expect(await oauthError(replay)).toBe("invalid_grant")
      // The replay revoked the rotated token too.
      const afterReplay = await oidc
        .refreshTokenGrant(config, rotated.refresh_token as string)
        .catch((e) => e)
      expect(await oauthError(afterReplay)).toBe("invalid_grant")
    })

    it("accepts http redirect URIs on loopback hosts for development projects only", async () => {
      const local = {
        client_name: "Local app",
        redirect_uris: ["http://localhost:3000/api/auth/callback/ezauth"],
        token_endpoint_auth_method: "client_secret_basic" as const,
      }
      const registered = await a.createOAuthClient(local)
      expect(registered.redirect_uris).toEqual(local.redirect_uris)
      const lan = a.createOAuthClient({ ...local, redirect_uris: ["http://192.168.1.20:3000/cb"] })
      await expect(lan).rejects.toMatchObject({ statusCode: 400 })

      const production = buildProjectAuth(
        {
          db,
          authUrl: AUTH_URL,
          masterSecret: "test-master-secret-not-used-anywhere-else",
          sendEmail: async () => {},
          loadProject: async () => null,
        },
        { ...(projects.get(a.project.ref) as TenantProject), environment: "production" },
      )
      await expect(production.createOAuthClient(local)).rejects.toMatchObject({ statusCode: 400 })
      const secure = await production.createOAuthClient({
        ...local,
        redirect_uris: ["https://app.example.test/api/auth/callback/ezauth"],
      })
      expect(secure.client_id).toBeTruthy()
    })

    it("completes sign-in with Auth.js against project A", async () => {
      const app = "https://app.example.test"
      const registered = await a.createOAuthClient({
        client_name: "Auth.js app",
        redirect_uris: [`${app}/auth/callback/ezauth`],
        token_endpoint_auth_method: "client_secret_basic",
        grant_types: ["authorization_code"],
      })
      const authjs: AuthConfig = {
        basePath: "/auth",
        secret: "authjs-secret-for-the-spike-test-only-000",
        trustHost: true,
        providers: [
          {
            id: "ezauth",
            name: "EZ Auth",
            type: "oidc",
            issuer: a.issuer,
            clientId: registered.client_id,
            clientSecret: registered.client_secret,
            authorization: { params: { scope: "openid profile email" } },
            checks: ["pkce", "state", "nonce"],
            [authjsFetch]: fetchViaRuntime as typeof fetch,
          },
        ],
      }
      const jar = new Map<string, string>()
      const keep = (response: Response) => {
        for (const cookie of response.headers.getSetCookie()) {
          const [pair = ""] = cookie.split(";")
          const at = pair.indexOf("=")
          jar.set(pair.slice(0, at), pair.slice(at + 1))
        }
        return response
      }
      const appRequest = async (path: string, init: RequestInit = {}) => {
        const headers = new Headers(init.headers)
        headers.set("cookie", [...jar].map(([name, value]) => `${name}=${value}`).join("; "))
        return keep(
          await Auth(
            new Request(path.startsWith("https://") ? path : `${app}${path}`, { ...init, headers }),
            authjs,
          ),
        )
      }

      const { csrfToken } = (await (await appRequest("/auth/csrf")).json()) as { csrfToken: string }
      const signIn = await appRequest("/auth/signin/ezauth", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ csrfToken, callbackUrl: `${app}/dashboard` }).toString(),
      })
      const authorizationUrl = signIn.headers.get("location") ?? ""
      expect(authorizationUrl.startsWith(`${a.issuer}/oauth2/authorize?`)).toBe(true)
      expect(new URL(authorizationUrl).searchParams.get("code_challenge_method")).toBe("S256")

      const authorize = await call(a, authorizationUrl, { cookie: cookieA })
      const callback = authorize.headers.get("location") ?? ""

      const finished = await appRequest(callback)
      expect(finished.headers.get("location")).toBe(`${app}/dashboard`)
      const session = (await (await appRequest("/auth/session")).json()) as { user?: { email?: string } }
      expect(session.user?.email).toBe(email)
    })

    it("refuses project A's clients and tokens in project B", async () => {
      const bearer = { authorization: `Bearer ${rotated.access_token}` }
      expect((await call(b, "/oauth2/userinfo", { headers: bearer })).status).toBe(401)

      const configB = await discover(b)
      const refreshAtB = await oidc.refreshTokenGrant(configB, tokens.refresh_token as string).catch((e) => e)
      expect(await oauthError(refreshAtB)).toBe("invalid_client")
      const introspection = await oidc.tokenIntrospection(configB, rotated.access_token).catch((e) => e)
      expect(await oauthError(introspection)).toBe("invalid_client")
      const revocation = await oidc.tokenRevocation(configB, rotated.access_token).catch((e) => e)
      expect(await oauthError(revocation)).toBe("invalid_client")

      const authorizeAtB = oidc.buildAuthorizationUrl(configB, {
        redirect_uri: REDIRECT,
        scope: "openid",
        code_challenge: await oidc.calculatePKCECodeChallenge(oidc.randomPKCECodeVerifier()),
        code_challenge_method: "S256",
      })
      const response = await call(b, authorizeAtB.href)
      expect(response.headers.get("location") ?? "").not.toMatch(/[?&]code=/)
    })

    /** A new session for the OIDC user in project A, and the application's tokens from it. */
    const signedInApp = async (configuration = config) => {
      const cookie = cookiesOf(await signIn(a, email, password))
      const verifier = oidc.randomPKCECodeVerifier()
      const authorizationUrl = oidc.buildAuthorizationUrl(configuration, {
        redirect_uri: REDIRECT,
        scope: "openid email offline_access",
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
        state: "app-state",
      })
      const authorize = await call(a, authorizationUrl.href, { cookie })
      const appTokens = await oidc.authorizationCodeGrant(
        configuration,
        new URL(authorize.headers.get("location") ?? ""),
        { pkceCodeVerifier: verifier, expectedState: "app-state", idTokenExpected: true },
      )
      return { cookie, tokens: appTokens, idToken: appTokens.id_token as string }
    }
    const sessionOf = async (cookie: string) =>
      (await (await call(a, "/get-session", { cookie })).json()) as { session: { id: string } } | null

    it("introspects and revokes tokens only for the client that authenticates (RFC 7662, RFC 7009)", async () => {
      const { tokens: app } = await signedInApp()
      const active = await oidc.tokenIntrospection(config, app.access_token)
      expect(active).toMatchObject({ active: true, client_id: client.client_id })

      // Both endpoints need the client's authentication.
      const form = { "content-type": "application/x-www-form-urlencoded" }
      for (const endpoint of ["/oauth2/introspect", "/oauth2/revoke"]) {
        const anonymous = await a.auth.handler(
          new Request(`${a.issuer}${endpoint}`, {
            method: "POST",
            headers: { ...form, "x-forwarded-for": nextIp() },
            body: new URLSearchParams({ token: app.access_token }).toString(),
          }),
        )
        expect(anonymous.status, endpoint).toBe(401)
      }

      await expectScopedTo(a, () => oidc.tokenRevocation(config, app.access_token))
      expect((await oidc.tokenIntrospection(config, app.access_token)).active).toBe(false)
      const bearer = { authorization: `Bearer ${app.access_token}` }
      expect((await call(a, "/oauth2/userinfo", { headers: bearer })).status).toBe(401)

      await oidc.tokenRevocation(config, app.refresh_token as string, { token_type_hint: "refresh_token" })
      const refresh = await oidc.refreshTokenGrant(config, app.refresh_token as string).catch((e) => e)
      expect(await oauthError(refresh)).toBe("invalid_grant")
    })

    describe("RP-initiated logout (OIDC RP-Initiated Logout 1.0)", () => {
      const POST_LOGOUT = "https://app.example.test/signed-out"
      let logoutClient: { client_id: string; client_secret?: string }
      let logoutConfig: oidc.Configuration

      /** A top-level browser navigation (or form post) to project `tenant`, through the app's entry point. */
      const browse = (tenant: ProjectAuth, target: string, cookie = "", form?: Record<string, string>) =>
        handleProjectRequest(
          runtime,
          new Request(target, {
            method: form ? "POST" : "GET",
            headers: {
              accept: "text/html",
              "sec-fetch-mode": "navigate",
              "x-forwarded-for": nextIp(),
              ...(cookie ? { cookie } : {}),
              ...(form ? { origin: AUTH_URL, "content-type": "application/x-www-form-urlencoded" } : {}),
            },
            body: form ? new URLSearchParams(form).toString() : undefined,
            redirect: "manual",
          }),
          tenant.project.ref,
        )
      const endSessionUrl = (configuration: oidc.Configuration, parameters: Record<string, string>) =>
        oidc.buildEndSessionUrl(configuration, parameters).href

      beforeAll(async () => {
        logoutClient = await a.createOAuthClient({
          client_name: "Logout app",
          redirect_uris: [REDIRECT],
          post_logout_redirect_uris: [POST_LOGOUT],
          token_endpoint_auth_method: "client_secret_basic",
          grant_types: ["authorization_code", "refresh_token"],
        })
        logoutConfig = await discover(a, logoutClient)
      })

      it("puts the session in the ID token, for the logout hint", async () => {
        const { cookie, idToken } = await signedInApp(logoutConfig)
        expect(decodeJwt(idToken).sid).toBe((await sessionOf(cookie))?.session.id)
      })

      it("ends the session the hint names and returns to the registered URI with state", async () => {
        const { cookie, idToken, tokens: app } = await signedInApp(logoutConfig)
        const target = endSessionUrl(logoutConfig, {
          id_token_hint: idToken,
          post_logout_redirect_uri: POST_LOGOUT,
          state: "bye",
        })
        const response = await expectScopedTo(a, () => browse(a, target, cookie))
        expect(response.status).toBe(302)
        expect(response.headers.get("location")).toBe(`${POST_LOGOUT}?state=bye`)
        expect(response.headers.getSetCookie().some((c) => /session_token=;/.test(c))).toBe(true)
        expect(await sessionOf(cookie)).toBeNull()
        // The access token from that session stops working. An offline_access refresh token outlives the
        // browser session (OIDC Back-Channel Logout 1.0 §2.7): an application that wants it gone revokes it.
        expect((await oidc.tokenIntrospection(logoutConfig, app.access_token)).active).toBe(false)
        const offline = await oidc.refreshTokenGrant(logoutConfig, app.refresh_token as string)
        expect(offline.access_token).toBeTruthy()
      })

      it("never follows an unregistered URI: the user lands on the hosted signed-out page", async () => {
        const { cookie, idToken } = await signedInApp(logoutConfig)
        const target = endSessionUrl(logoutConfig, {
          id_token_hint: idToken,
          post_logout_redirect_uri: "https://evil.example/after",
        })
        const response = await browse(a, target, cookie)
        expect(response.status).toBe(303)
        expect(response.headers.get("location")).toBe(`/p/${a.project.ref}/signed-out?unregistered=1`)
        expect(await sessionOf(cookie)).toBeNull()
      })

      it("asks the user first without a hint, then signs out from the hosted confirmation", async () => {
        const { cookie } = await signedInApp(logoutConfig)
        const target = endSessionUrl(logoutConfig, { post_logout_redirect_uri: POST_LOGOUT, state: "later" })
        const asked = await browse(a, target, cookie)
        expect(asked.status).toBe(303)
        expect(asked.headers.get("location")).toBe(`/p/${a.project.ref}/confirm-sign-out`)
        expect(await sessionOf(cookie)).not.toBeNull()
        const confirmation = asked.headers.getSetCookie().find((c) => /logout/i.test(c.split("=")[0] ?? ""))
        expect(confirmation).toMatch(new RegExp(`Path=/p/${a.project.ref}/oauth2/end-session/confirm`, "i"))

        const confirmUrl = `${a.issuer}/oauth2/end-session/confirm`
        const withoutState = await browse(a, confirmUrl, cookie, { action: "confirm" })
        expect(withoutState.headers.get("location")).toBe(`/p/${a.project.ref}/signed-out?error=expired`)
        expect(await sessionOf(cookie)).not.toBeNull()

        const confirmed = await browse(a, confirmUrl, `${cookie}; ${cookiesOf(asked)}`, { action: "confirm" })
        expect(confirmed.status).toBe(302)
        expect(confirmed.headers.get("location")).toBe(`${POST_LOGOUT}?state=later`)
        expect(await sessionOf(cookie)).toBeNull()
      })

      it("refuses another project's hint and leaves the session alone", async () => {
        const { cookie, idToken } = await signedInApp(logoutConfig)
        const atB = await discover(b, logoutClient)
        const target = endSessionUrl(atB, { id_token_hint: idToken, post_logout_redirect_uri: POST_LOGOUT })
        const response = await browse(b, target)
        expect(response.status).toBe(303)
        expect(response.headers.get("location")).toBe(`/p/${b.project.ref}/signed-out?error=invalid`)
        expect(await sessionOf(cookie)).not.toBeNull()
      })
    })
  })

  describe("social sign-in and magic links (Roadmap 4.4)", () => {
    const SOCIAL: Methods = { password: true, magicLink: true, github: true, google: false }
    let c: ProjectAuth
    let d: ProjectAuth
    let clientC: { client_id: string }

    /** GitHub as Better Auth's provider sees it: the profile behind each authorization code. */
    interface GitHubUser {
      id: number
      email: string
      verified: boolean
    }
    const github = new Map<string, GitHubUser>()
    const tokenRequests: URLSearchParams[] = []
    const realFetch = globalThis.fetch

    const pages = (tenant: ProjectAuth) => ({
      signIn: `/p/${tenant.project.ref}/sign-in`,
      signedIn: `/p/${tenant.project.ref}/signed-in`,
    })
    const hasSession = (response: Response) =>
      response.headers.getSetCookie().some((cookie) => /session_token=[^;]+/.test(cookie.split(";")[0] ?? ""))
    const errorOf = (response: Response) =>
      new URL(response.headers.get("location") ?? "", AUTH_URL).searchParams.get("error")

    /** An application's authorization request without a session: the signed sign-in page it lands on. */
    const signInPage = async (tenant: ProjectAuth, clientId: string) => {
      const query = new URLSearchParams({
        client_id: clientId,
        redirect_uri: REDIRECT,
        response_type: "code",
        scope: "openid email profile",
        code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
        code_challenge_method: "S256",
        state: "social-state",
      })
      const response = await call(tenant, `/oauth2/authorize?${query}`)
      return new URL(response.headers.get("location") ?? "", AUTH_URL)
    }

    /** "Continue with GitHub" on a hosted page, GitHub's answer for `code`, then the provider's callback. */
    const withGitHub = async (tenant: ProjectAuth, code: string, oauthQuery?: string) => {
      const { signIn, signedIn } = pages(tenant)
      const start = await call(tenant, "/sign-in/social", {
        body: {
          provider: "github",
          callbackURL: signedIn,
          errorCallbackURL: signIn,
          ...(oauthQuery ? { oauth_query: oauthQuery } : {}),
        },
      })
      expect(start.status).toBe(200)
      const authorize = new URL(((await start.json()) as { url: string }).url)
      const state = authorize.searchParams.get("state") ?? ""
      const callback = await call(tenant, `/callback/github?${new URLSearchParams({ code, state })}`, {
        cookie: cookiesOf(start),
        headers: { accept: "text/html", "sec-fetch-mode": "navigate" },
      })
      expect(callback.status).toBe(302)
      return { authorize, callback, location: callback.headers.get("location") ?? "" }
    }

    beforeAll(async () => {
      c = await addProject("Charlie", SOCIAL)
      d = await addProject("Delta", SOCIAL)
      clientC = await c.createOAuthClient({
        client_name: "Charlie app",
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: "client_secret_basic",
      })
      // GitHub's token and user endpoints, as Better Auth's GitHub provider calls them.
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const target = input instanceof Request ? input.url : input.toString()
        const headers = new Headers(input instanceof Request ? input.headers : init.headers)
        if (target === "https://github.com/login/oauth/access_token") {
          const body = new URLSearchParams(String(init.body ?? ""))
          tokenRequests.push(body)
          const code = body.get("code") ?? ""
          return Response.json(
            github.has(code)
              ? { access_token: `gho_${code}`, token_type: "bearer", scope: "read:user,user:email" }
              : { error: "bad_verification_code" },
          )
        }
        const user = github.get((headers.get("authorization") ?? "").replace(/^Bearer gho_/, ""))
        if (target === "https://api.github.com/user") {
          return user
            ? Response.json({
                id: user.id,
                login: `octo${user.id}`,
                name: null,
                email: null,
                avatar_url: null,
              })
            : new Response(null, { status: 401 })
        }
        if (target === "https://api.github.com/user/emails") {
          return user
            ? Response.json([{ email: user.email, primary: true, verified: user.verified }])
            : new Response(null, { status: 401 })
        }
        return realFetch(input, init)
      })
    })

    afterAll(() => {
      vi.unstubAllGlobals()
    })

    it("offers only the providers that are on and have credentials", () => {
      expect(c.socialProviders).toEqual(["github"])
      expect(a.socialProviders).toEqual([])
    })

    it("signs a new GitHub user in with the project's own OAuth app and returns to the application", async () => {
      github.set("new-user", { id: 4001, email: "octocat.new@example.com", verified: true })
      const page = await signInPage(c, clientC.client_id)
      expect(page.pathname).toBe(pages(c).signIn)
      const { authorize, location } = await expectScopedTo(c, () =>
        withGitHub(c, "new-user", page.search.slice(1)),
      )
      expect(`${authorize.origin}${authorize.pathname}`).toBe("https://github.com/login/oauth/authorize")
      expect(authorize.searchParams.get("client_id")).toBe(`github-client-${c.project.ref}`)
      expect(authorize.searchParams.get("redirect_uri")).toBe(
        `${AUTH_URL}/p/${c.project.ref}/callback/github`,
      )
      expect(tokenRequests.at(-1)?.get("client_secret")).toBe(`github-secret-${c.project.ref}`)

      // The provider kept the application's request through GitHub and continues it: a code, no consent.
      const back = new URL(location)
      expect(`${back.origin}${back.pathname}`).toBe(REDIRECT)
      expect(back.searchParams.get("code")).toBeTruthy()
      expect(back.searchParams.get("state")).toBe("social-state")

      const { rows } = await pool.query<{
        email_verified: boolean
        account_id: string
        access_token: string
      }>(
        `select u.email_verified, a.account_id, a.access_token from identity."user" u
         join identity.account a on a.project_id = u.project_id and a.user_id = u.id
         where u.project_id = $1 and u.email = $2 and a.provider_id = 'github'`,
        [c.project.id, "octocat.new@example.com"],
      )
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ email_verified: true, account_id: "4001" })
      expect(rows[0]?.access_token).not.toContain("gho_new-user") // stored encrypted
    })

    it("joins GitHub to an existing user only when both emails are verified", async () => {
      const email = "linked.person@example.com"
      const user = await signUp(c, email, "linked-password-1")
      await verify(c, email)

      github.set("unverified-email", { id: 4002, email, verified: false })
      const unverified = await withGitHub(c, "unverified-email")
      expect(new URL(unverified.location, AUTH_URL).pathname).toBe(pages(c).signIn)
      expect(errorOf(unverified.callback)).toBe("account_not_linked")
      expect(hasSession(unverified.callback)).toBe(false)

      github.set("verified-email", { id: 4003, email, verified: true })
      const linked = await expectScopedTo(c, () => withGitHub(c, "verified-email"))
      expect(new URL(linked.location, AUTH_URL).pathname).toBe(pages(c).signedIn)
      expect(hasSession(linked.callback)).toBe(true)
      const accounts = await pool.query<{ provider_id: string; account_id: string }>(
        `select provider_id, account_id from identity.account where project_id = $1 and user_id = $2
         order by provider_id`,
        [c.project.id, user.id],
      )
      expect(accounts.rows).toEqual([
        { provider_id: "credential", account_id: user.id },
        { provider_id: "github", account_id: "4003" },
      ])

      // An account whose owner never verified the email is never joined, even by a verified GitHub email.
      const unclaimed = "never.verified@example.com"
      await signUp(c, unclaimed, "unverified-password-1")
      github.set("takeover", { id: 4004, email: unclaimed, verified: true })
      const takeover = await withGitHub(c, "takeover")
      expect(errorOf(takeover.callback)).toBe("account_not_linked")
      const joined = await pool.query(
        `select 1 from identity.account a join identity."user" u on u.project_id = a.project_id and u.id = a.user_id
         where u.project_id = $1 and u.email = $2 and a.provider_id = 'github'`,
        [c.project.id, unclaimed],
      )
      expect(joined.rows).toHaveLength(0)
    })

    it("asks a new user whose GitHub email is not verified to verify it first", async () => {
      const email = "unverified.octocat@example.com"
      github.set("unverified-new", { id: 4005, email, verified: false })
      const { callback } = await withGitHub(c, "unverified-new")
      expect(errorOf(callback)).toBe("email_not_verified")
      expect(hasSession(callback)).toBe(false)
      expect(verificationMail(c, email).projectName).toBe("Charlie")
    })

    it("keeps one GitHub account apart in two projects", async () => {
      github.set("everywhere", { id: 4006, email: "everywhere@example.com", verified: true })
      const inC = await expectScopedTo(c, () => withGitHub(c, "everywhere"), d)
      const inD = await expectScopedTo(d, () => withGitHub(d, "everywhere"), c)
      expect(inD.authorize.searchParams.get("client_id")).toBe(`github-client-${d.project.ref}`)
      expect(hasSession(inC.callback) && hasSession(inD.callback)).toBe(true)
      const { rows } = await pool.query<{ project_id: string; user_id: string }>(
        `select project_id, user_id from identity.account where provider_id = 'github' and account_id = '4006'`,
      )
      expect(rows.map((row) => row.project_id).sort()).toEqual([c.project.id, d.project.id].sort())
      expect(rows[0]?.user_id).not.toBe(rows[1]?.user_id)
      expect(await (await call(d, "/get-session", { cookie: cookiesOf(inC.callback) })).json()).toBeNull()
    })

    const magicMail = (tenant: ProjectAuth, email: string) => {
      const message = mail.findLast(
        (m) => m.kind === "magic-link" && m.to === email && m.projectRef === tenant.project.ref,
      )
      if (!message) throw new Error(`no sign-in link for ${email} in ${tenant.project.ref}`)
      return message
    }

    it("emails a single-use, hashed sign-in link that creates the account and continues", async () => {
      const email = "magic.person@example.com"
      const returnTo = `/p/${c.project.ref}/oauth2/authorize?client_id=${clientC.client_id}&scope=openid`
      const next = `${pages(c).signedIn}?return_to=${encodeURIComponent(returnTo)}`
      const sent = await expectScopedTo(c, () =>
        call(c, "/sign-in/magic-link", {
          body: { email, callbackURL: next, newUserCallbackURL: next, errorCallbackURL: next },
        }),
      )
      expect(sent.status).toBe(200)
      const message = magicMail(c, email)
      expect(message).toMatchObject({ projectName: "Charlie", expiresInMinutes: 15 })
      const link = new URL(message.url)
      expect(link.pathname).toBe(`/p/${c.project.ref}/magic-link/verify`)
      const token = link.searchParams.get("token") ?? ""
      expect(token.length).toBeGreaterThanOrEqual(32)
      const stored = await pool.query<{ identifier: string }>(
        `select identifier from identity.verification where project_id = $1 and identifier like 'magic-link:%'`,
        [c.project.id],
      )
      expect(stored.rows.length).toBeGreaterThan(0)
      expect(stored.rows.some((row) => row.identifier.includes(token))).toBe(false)

      const first = await expectScopedTo(c, () => call(c, message.url))
      expect(first.status).toBe(302)
      expect(first.headers.get("location")).toBe(new URL(next, AUTH_URL).href)
      expect(hasSession(first)).toBe(true)
      const user = await pool.query(
        `select email_verified from identity."user" where project_id = $1 and email = $2`,
        [c.project.id, email],
      )
      expect(user.rows).toEqual([{ email_verified: true }])

      const again = await call(c, message.url)
      expect(errorOf(again)).toBe("INVALID_TOKEN")
      expect(hasSession(again)).toBe(false)
    })

    it("refuses sign-in links in another project and after 15 minutes", async () => {
      const email = "late.magic@example.com"
      await call(c, "/sign-in/magic-link", { body: { email, callbackURL: pages(c).signedIn } })
      const { url } = magicMail(c, email)
      const elsewhere = new URL(url)
      elsewhere.pathname = elsewhere.pathname.replace(c.project.ref, d.project.ref)
      expect(errorOf(await call(d, elsewhere.toString()))).toBe("INVALID_TOKEN")

      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 16 * 60_000 })
      try {
        expect(errorOf(await call(c, url))).toBe("INVALID_TOKEN")
      } finally {
        vi.useRealTimers()
      }
    })

    it("removes a password nobody proved when the email's owner opens a sign-in link", async () => {
      // Someone registered the email with their own password and never verified it.
      const email = "pre.registered@example.com"
      await signUp(c, email, "attacker-password-1")
      await call(c, "/sign-in/magic-link", { body: { email, callbackURL: pages(c).signedIn } })
      const opened = await expectScopedTo(c, () => call(c, magicMail(c, email).url))
      expect(hasSession(opened)).toBe(true)
      const { rows } = await pool.query<{ email_verified: boolean; accounts: string }>(
        `select u.email_verified, count(a.id)::text as accounts from identity."user" u
         left join identity.account a on a.project_id = u.project_id and a.user_id = u.id
         where u.project_id = $1 and u.email = $2 group by u.email_verified`,
        [c.project.id, email],
      )
      expect(rows).toEqual([{ email_verified: true, accounts: "0" }])
      expect((await signIn(c, email, "attacker-password-1")).status).toBe(401)
    })

    it("has no magic link endpoint when the project has not turned magic links on", async () => {
      expect(
        (await call(a, "/sign-in/magic-link", { body: { email: EMAIL, callbackURL: "/" } })).status,
      ).toBe(404)
    })

    it("limits sign-in link requests per project (5 per hour per IP)", async () => {
      const ip = "192.0.2.44"
      const statuses: number[] = []
      for (let i = 0; i < 6; i++) {
        const body = { email: `limit${i}@example.com`, callbackURL: "/" }
        statuses.push((await call(d, "/sign-in/magic-link", { body, ip })).status)
      }
      expect(statuses).toEqual([200, 200, 200, 200, 200, 429])
      expect(
        (await call(c, "/sign-in/magic-link", { body: { email: "limit@example.com" }, ip })).status,
      ).toBe(200)
    })
  })

  describe("rate limits", () => {
    it("counts each project's requests separately", async () => {
      const rule = { window: 60, max: 3 }
      const storageA = projectRateLimitStorage(db, a.project.id)
      const storageB = projectRateLimitStorage(db, b.project.id)
      const key = `spike:${newId()}`
      const results = []
      for (let i = 0; i < 4; i++) results.push(await storageA.consume(key, rule))
      expect(results.map((r) => r.allowed)).toEqual([true, true, true, false])
      expect(results[3]?.retryAfter).toBeGreaterThan(0)
      expect(results[3]?.retryAfter).toBeLessThanOrEqual(60)
      expect((await storageB.consume(key, rule)).allowed).toBe(true)
    })

    it("limits sign-in attempts per project over HTTP (10 per minute per IP)", async () => {
      const ip = "192.0.2.10"
      const statuses: number[] = []
      for (let i = 0; i < 11; i++) statuses.push((await signIn(a, EMAIL, "wrong-password", ip)).status)
      expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true)
      expect(statuses[10]).toBe(429)
      expect((await signIn(b, EMAIL, "wrong-password", ip)).status).toBe(401)
      expect((await signIn(a, EMAIL, "wrong-password", "192.0.2.11")).status).toBe(401)
    })
  })

  describe("runtime", () => {
    it("caches instances per config version", async () => {
      const ref = a.project.ref
      expect(await runtime.projectAuth(ref)).toBe(a)
      const cached = runtime.size
      const project = projects.get(ref) as TenantProject
      projects.set(ref, { ...project, configVersion: project.configVersion + 1 })
      const next = await runtime.projectAuth(ref)
      expect(next).not.toBe(a)
      expect(await runtime.projectAuth(ref)).toBe(next)
      expect(runtime.size).toBe(cached) // A's old version was dropped
      expect(await runtime.projectAuth("p_doesnotexist")).toBeNull()
    })

    it("loads live projects and their settings from the console schema", async () => {
      const load = projectLoader(db)
      expect(await load(a.project.ref)).toBeNull() // no settings row yet
      await db.insert(consoleTables.projectSettings).values({
        projectId: a.project.id,
        methods: { password: true, github: "yes" },
        brand: { color: "#777777", logoUrl: "https://cdn.example.com/logo.svg", theme: "dark" },
        sessionTtl: 3600,
        refreshTtl: 86_400,
      })
      expect(await load(a.project.ref)).toEqual({
        id: a.project.id,
        ref: a.project.ref,
        name: "Alpha",
        configVersion: 1,
        environment: "development",
        // Only `true` turns a method on; a stored color that fails the contrast rule is dropped.
        methods: { password: true, magicLink: false, github: false, google: false },
        brand: { logoUrl: "https://cdn.example.com/logo.svg", color: null, theme: "dark" },
        sessionTtl: 3600,
        refreshTtl: 86_400,
      })
      expect(await load("p_doesnotexist")).toBeNull()
      expect(await load("not a ref")).toBeNull()
      const setDeleted = (deletedAt: Date | null) =>
        db.update(consoleTables.project).set({ deletedAt }).where(eq(consoleTables.project.id, a.project.id))
      await setDeleted(new Date())
      expect(await load(a.project.ref)).toBeNull()
      await setDeleted(null)
    })

    it("decrypts a project's social credentials, and leaves a provider off when it cannot", async () => {
      const key = (byte: number) => Buffer.alloc(32, byte).toString("base64url")
      const box = createSecretBox(`t1:${key(7)}`)
      await db.insert(consoleTables.socialConnection).values({
        projectId: b.project.id,
        provider: "github",
        clientId: "Iv1.loader",
        clientSecretJwe: await box.encrypt("loader-secret"),
        keyId: box.keyId,
      })
      const passwordOnly = projects.get(b.project.ref) as TenantProject
      const project = {
        ...passwordOnly,
        methods: { password: true, magicLink: false, github: true, google: true },
      }
      const warnings: string[] = []
      const warn = (message: string) => warnings.push(message)

      expect(await socialCredentialsLoader(db, box, warn)(project)).toEqual({
        github: { clientId: "Iv1.loader", clientSecret: "loader-secret" },
      })
      expect(warnings).toEqual([
        `[auth] Google sign-in is off for ${b.project.ref}: no credentials are saved`,
      ])

      warnings.length = 0
      expect(await socialCredentialsLoader(db, createSecretBox(`t2:${key(9)}`), warn)(project)).toEqual({})
      expect(await socialCredentialsLoader(db, null, warn)(project)).toEqual({})
      expect(warnings).toEqual([
        `[auth] GitHub sign-in is off for ${b.project.ref}: its stored secret cannot be decrypted with EZAUTH_ENCRYPTION_KEYS`,
        `[auth] Google sign-in is off for ${b.project.ref}: no credentials are saved`,
        `[auth] GitHub sign-in is off for ${b.project.ref}: EZAUTH_ENCRYPTION_KEYS is not set on this app`,
        `[auth] Google sign-in is off for ${b.project.ref}: EZAUTH_ENCRYPTION_KEYS is not set on this app`,
      ])
      expect(await socialCredentialsLoader(db, box, warn)(passwordOnly)).toEqual({})
    })

    it("measures Argon2id and instance start-up", async () => {
      const time = async (work: () => Promise<unknown> | unknown) => {
        const started = performance.now()
        await work()
        return performance.now() - started
      }
      const argon2 = await time(() => hashPassword("measure-me-please"))
      const project = {
        ...(projects.get(b.project.ref) as TenantProject),
        id: newId(),
        ref: "p_timingprobe0",
      }
      await db
        .insert(consoleTables.project)
        .values({ id: project.id, ref: project.ref, organizationId, name: "T", slug: "t" })
      projects.set(project.ref, project)
      let fresh: ProjectAuth | undefined
      const build = await time(() => {
        fresh = buildProjectAuth(
          {
            db,
            authUrl: AUTH_URL,
            masterSecret: "x".repeat(32),
            sendEmail: async () => {},
            loadProject: async () => null,
          },
          project,
        )
      })
      const instance = fresh as ProjectAuth
      const discovery = await time(async () =>
        expect((await call(instance, "/.well-known/openid-configuration")).status).toBe(200),
      )
      // The first JWKS request generates and stores the project's RSA key pair.
      const firstKey = await time(async () => expect((await call(instance, "/jwks")).status).toBe(200))

      console.info(
        `[spike timings] argon2id hash ${argon2.toFixed(0)} ms, instance build ${build.toFixed(1)} ms, ` +
          `first discovery ${discovery.toFixed(0)} ms, first JWKS with RSA key generation ${firstKey.toFixed(0)} ms`,
      )
      expect(argon2).toBeLessThan(2000)
      expect(build + discovery).toBeLessThan(2000)
    })
  })

  it("sent no statement to identity without the right project", () => {
    const ids = [...projects.values()].map((project) => project.id)
    const touched = statements.filter((s) => /"identity"\.|\bidentity\./.test(s.sql))
    expect(touched.length).toBeGreaterThan(50)
    for (const statement of touched) {
      expect(statement.sql, statement.sql).toMatch(/project_id/)
      const named = ids.filter((id) => statement.params.includes(id))
      expect(named, statement.sql).toHaveLength(1)
    }
  })
})
