/**
 * Phase 1.4 spike evidence (docs/ARCHITECTURE.md §4.6, ADR 002): two projects served by one database and
 * one process, through the real tenant runtime and the real Better Auth instances.
 *
 * Needs TEST_DATABASE_URL (a `*_test` database; migrations are applied, nothing is dropped). Every
 * statement Drizzle sends is recorded, so the suite can check that each one touching `identity` names the
 * right project.
 */

import { Auth, type AuthConfig, customFetch as authjsFetch } from "@auth/core"
import { newId } from "@ezauth/crypto"
import { hashPassword } from "@ezauth/crypto/password"
import { identityDatabase } from "@ezauth/db"
import { runMigrations } from "@ezauth/db/migrate"
import { consoleTables } from "@ezauth/db/schema"
import { eq, inArray } from "drizzle-orm"
import { createLocalJWKSet, decodeJwt, type JSONWebKeySet, jwtVerify } from "jose"
import * as oidc from "openid-client"
import pg from "pg"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import {
  buildProjectAuth,
  createTenantRuntime,
  type EmailMessage,
  type ProjectAuth,
  projectLoader,
  type TenantProject,
} from "./index.ts"
import { projectRateLimitStorage } from "./rate-limit.ts"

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
  const expectScopedTo = async <T>(tenant: ProjectAuth, work: () => Promise<T>) => {
    const from = statements.length
    const result = await work()
    const other = tenant === a ? b : a
    const touched = statements.slice(from).filter((s) => /"identity"\.|\bidentity\./.test(s.sql))
    expect(touched.length).toBeGreaterThan(0)
    for (const statement of touched) {
      expect(statement.sql, statement.sql).toMatch(/project_id/)
      expect(statement.params, statement.sql).toContain(tenant.project.id)
      expect(statement.params, statement.sql).not.toContain(other.project.id)
    }
    return result
  }

  const addProject = async (name: string) => {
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
      methods: { password: true, magicLink: false, github: false, google: false },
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
    const discover = (tenant: ProjectAuth) =>
      oidc.discovery(
        new URL(tenant.issuer),
        client.client_id,
        undefined,
        oidc.ClientSecretBasic(client.client_secret as string),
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

      const authorizeAtB = oidc.buildAuthorizationUrl(configB, {
        redirect_uri: REDIRECT,
        scope: "openid",
        code_challenge: await oidc.calculatePKCECodeChallenge(oidc.randomPKCECodeVerifier()),
        code_challenge_method: "S256",
      })
      const response = await call(b, authorizeAtB.href)
      expect(response.headers.get("location") ?? "").not.toMatch(/[?&]code=/)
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
      const project = projects.get(ref) as TenantProject
      projects.set(ref, { ...project, configVersion: project.configVersion + 1 })
      const next = await runtime.projectAuth(ref)
      expect(next).not.toBe(a)
      expect(await runtime.projectAuth(ref)).toBe(next)
      expect(runtime.size).toBe(2) // A's old version was dropped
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
