/**
 * Interoperability against a deployment (Roadmap 4.6): standard clients sign a user in through the
 * deployment's hosted pages, and a second project refuses the first one's clients and tokens.
 *
 *   INTEROP_AUTH_URL=https://ezauth-auth.vercel.app DATABASE_URL=<its database> EZAUTH_SECRET=<its secret> \
 *     npm run test:interop
 *
 * It creates two temporary development projects (so the applications may use http://localhost), their
 * applications and an end user, with the same tenant runtime code the deployment runs (same database, same
 * master secret), and deletes them at the end, also when a check fails. Nothing secret is printed. Without
 * the three variables every test is skipped; the regular end-to-end run (`npm run test:e2e`) ignores this file.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { Auth, type AuthConfig } from "@auth/core"
import AxeBuilder from "@axe-core/playwright"
import { newId, randomToken } from "@ezauth/crypto"
import { identityDatabase } from "@ezauth/db"
import { consoleTables } from "@ezauth/db/schema"
import { buildProjectAuth, type EmailMessage, type ProjectAuth, projectLoader } from "@ezauth/tenancy"
import { type BrowserContext, expect, type Page, test } from "@playwright/test"
import { eq, inArray } from "drizzle-orm"
import { createRemoteJWKSet, type JSONWebKeySet, jwtVerify } from "jose"
import * as oidc from "openid-client"
import pg from "pg"

const AUTH_URL = process.env.INTEROP_AUTH_URL
const DATABASE_URL = process.env.DATABASE_URL
const SECRET = process.env.EZAUTH_SECRET
test.skip(!AUTH_URL || !DATABASE_URL || !SECRET, "needs INTEROP_AUTH_URL, DATABASE_URL and EZAUTH_SECRET")
test.describe.configure({ mode: "serial" })

/** The openid-client application and the Auth.js application, both served on this machine. */
const APP = "http://localhost:3997"
const AUTHJS = "http://localhost:3996"
const wcag = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]
/** A local deployment (http://localhost:3001) for trying the test out; real deployments are https. */
const insecure = AUTH_URL?.startsWith("http://") ? { execute: [oidc.allowInsecureRequests] } : undefined

const email = `interop+${newId()}@example.com`
const password = randomToken(18)
const organizationId = `org_${newId()}`
const projectIds: string[] = []
const mail: EmailMessage[] = []
let pool: pg.Pool
let a: ProjectAuth
let b: ProjectAuth
let client: { client_id: string; client_secret?: string }
let config: oidc.Configuration
let servers: Server[] = []
/** One browser session for the openid-client application, kept across tests like a real user's. */
let context: BrowserContext
let page: Page
/** The ID token of the last finished sign-in, for the logout hint. */
let lastIdToken = ""

const html = (response: ServerResponse, title: string) => {
  response.setHeader("content-type", "text/html")
  response.end(`<!doctype html><html lang="en"><title>${title}</title><h1>${title}</h1></html>`)
}
const listen = (port: string, handler: (request: IncomingMessage, response: ServerResponse) => void) =>
  new Promise<void>((resolve) => {
    const server = createServer(handler)
    servers.push(server)
    server.listen(Number(port), resolve)
  })

/** The OAuth error code of an openid-client failure (see `tenant.test.ts`). */
async function oauthError(failure: unknown) {
  if (failure instanceof oidc.ResponseBodyError) return failure.error
  if (failure instanceof oidc.WWWAuthenticateChallengeError) {
    const body = (await failure.response.json().catch(() => ({}))) as { error?: string }
    return body.error ?? `challenge:${failure.cause[0]?.scheme}`
  }
  throw failure
}

/** A development project with password sign-in, and its instance as this machine builds it. */
async function addProject(name: string): Promise<ProjectAuth> {
  const db = identityDatabase(pool)
  const ref = `p_${newId().replaceAll("-", "").slice(-16)}`
  const [row] = await db
    .insert(consoleTables.project)
    .values({ ref, organizationId, name, slug: `interop-${ref.slice(-8)}`, environment: "development" })
    .returning({ id: consoleTables.project.id })
  if (!row) throw new Error("project insert returned nothing")
  projectIds.push(row.id)
  await db.insert(consoleTables.projectSettings).values({ projectId: row.id, methods: { password: true } })
  const project = await projectLoader(db)(ref)
  if (!project) throw new Error(`${ref} cannot be loaded`)
  return buildProjectAuth(
    {
      db,
      authUrl: new URL(AUTH_URL as string).origin,
      masterSecret: SECRET as string,
      sendEmail: async (message) => {
        mail.push(message)
      },
      loadProject: async () => project,
    },
    project,
  )
}

/** The application's side of a sign-in: an authorization request with PKCE, and the code exchange. */
async function startSignIn(configuration = config) {
  const verifier = oidc.randomPKCECodeVerifier()
  const state = oidc.randomState()
  const nonce = oidc.randomNonce()
  const url = oidc.buildAuthorizationUrl(configuration, {
    redirect_uri: `${APP}/callback`,
    scope: "openid profile email offline_access",
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    state,
    nonce,
  })
  return {
    url: url.href,
    finish: async () => {
      await expect(page).toHaveURL((url) => url.href.startsWith(`${APP}/callback?`))
      const tokens = await oidc.authorizationCodeGrant(configuration, new URL(page.url()), {
        pkceCodeVerifier: verifier,
        expectedState: state,
        expectedNonce: nonce,
        idTokenExpected: true,
      })
      lastIdToken = tokens.id_token as string
      return tokens
    },
  }
}

/** A sign-in when the browser already has the hosted session: straight back with a code. */
async function signedInAgain() {
  const signIn = await startSignIn()
  await page.goto(signIn.url)
  return signIn.finish()
}

test.beforeAll(async ({ browser }) => {
  pool = new pg.Pool({ connectionString: DATABASE_URL, max: 2 })
  await identityDatabase(pool)
    .insert(consoleTables.organization)
    .values({ id: organizationId, name: "Interop test", slug: organizationId })
  a = await addProject("Interop A")
  b = await addProject("Interop B")

  // The deployment must see the same database: the new project's discovery document answers there.
  const discovery = await fetch(`${a.issuer}/.well-known/openid-configuration`)
  expect(discovery.status, "the deployment does not use this DATABASE_URL").toBe(200)

  // The end user: signed up, and verified by opening the link on the deployment.
  await a.auth.api.signUpEmail({ body: { email, password, name: "Interop User" } })
  const link = mail.findLast((message) => message.kind === "verify-email" && message.to === email)
  expect(link?.url.startsWith(a.issuer)).toBe(true)
  const verified = await fetch(link?.url as string, { redirect: "manual" })
  expect(verified.status).toBe(302)
  expect(verified.headers.get("location") ?? "").not.toContain("error")

  client = await a.createOAuthClient({
    client_name: "Interop openid-client",
    redirect_uris: [`${APP}/callback`],
    post_logout_redirect_uris: [`${APP}/signed-out`],
    token_endpoint_auth_method: "client_secret_basic",
    grant_types: ["authorization_code", "refresh_token"],
  })
  config = await oidc.discovery(
    new URL(a.issuer),
    client.client_id,
    undefined,
    oidc.ClientSecretBasic(client.client_secret as string),
    insecure,
  )
  await listen(new URL(APP).port, (request, response) =>
    html(response, request.url?.startsWith("/signed-out") ? "Signed out of the app" : "Back in the app"),
  )
  context = await browser.newContext()
  page = await context.newPage()
})

test.afterAll(async () => {
  await context?.close()
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))))
  servers = []
  if (!pool) return
  const db = identityDatabase(pool)
  // Identity rows (users, sessions, clients, tokens, keys) go with their project (ON DELETE CASCADE).
  if (projectIds.length)
    await db.delete(consoleTables.project).where(inArray(consoleTables.project.id, projectIds))
  await db.delete(consoleTables.organization).where(eq(consoleTables.organization.id, organizationId))
  await pool.end()
})

test("openid-client signs the user in through the hosted sign-in page", async () => {
  const signIn = await startSignIn()
  await page.goto(signIn.url)
  await expect(page).toHaveURL((url) => url.href.startsWith(`${a.issuer}/sign-in?`))
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Interop A" })).toBeVisible()
  await expect(page.getByText("to continue to Interop openid-client")).toBeVisible()
  expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([])
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Continue" }).click()
  const tokens = await signIn.finish()

  const { payload, protectedHeader } = await jwtVerify(
    tokens.id_token as string,
    createRemoteJWKSet(new URL(`${a.issuer}/jwks`)),
    { issuer: a.issuer, audience: client.client_id, algorithms: ["RS256"] },
  )
  expect(protectedHeader.alg).toBe("RS256")
  expect(payload).toMatchObject({ email, email_verified: true })
  expect(payload.sid).toEqual(expect.any(String))
  expect((await oidc.fetchUserInfo(config, tokens.access_token, payload.sub as string)).email).toBe(email)

  const rotated = await oidc.refreshTokenGrant(config, tokens.refresh_token as string)
  expect(rotated.refresh_token).toBeTruthy()
  expect(rotated.refresh_token).not.toBe(tokens.refresh_token)
  const replay = await oidc.refreshTokenGrant(config, tokens.refresh_token as string).catch((e) => e)
  expect(await oauthError(replay)).toBe("invalid_grant")
})

test("openid-client introspects and revokes the application's tokens", async () => {
  const tokens = await signedInAgain()
  expect(await oidc.tokenIntrospection(config, tokens.access_token)).toMatchObject({
    active: true,
    client_id: client.client_id,
  })
  await oidc.tokenRevocation(config, tokens.access_token)
  expect((await oidc.tokenIntrospection(config, tokens.access_token)).active).toBe(false)
  const info = await fetch(`${a.issuer}/oauth2/userinfo`, {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  })
  expect(info.status).toBe(401)
  await oidc.tokenRevocation(config, tokens.refresh_token as string, { token_type_hint: "refresh_token" })
  const refresh = await oidc.refreshTokenGrant(config, tokens.refresh_token as string).catch((e) => e)
  expect(await oauthError(refresh)).toBe("invalid_grant")
})

test("project B refuses project A's clients and tokens", async () => {
  const tokens = await signedInAgain()
  const bearer = { authorization: `Bearer ${tokens.access_token}` }
  expect((await fetch(`${a.issuer}/oauth2/userinfo`, { headers: bearer })).status).toBe(200)
  expect((await fetch(`${b.issuer}/oauth2/userinfo`, { headers: bearer })).status).toBe(401)

  const atB = await oidc.discovery(
    new URL(b.issuer),
    client.client_id,
    undefined,
    oidc.ClientSecretBasic(client.client_secret as string),
    insecure,
  )
  const refresh = await oidc.refreshTokenGrant(atB, tokens.refresh_token as string).catch((e) => e)
  expect(await oauthError(refresh)).toBe("invalid_client")
  const introspection = await oidc.tokenIntrospection(atB, tokens.access_token).catch((e) => e)
  expect(await oauthError(introspection)).toBe("invalid_client")
  const revocation = await oidc.tokenRevocation(atB, tokens.access_token).catch((e) => e)
  expect(await oauthError(revocation)).toBe("invalid_client")

  const idToken = tokens.id_token as string
  const verifyAt = (keysOf: ProjectAuth, issuer: string) =>
    jwtVerify(idToken, createRemoteJWKSet(new URL(`${keysOf.issuer}/jwks`)), {
      issuer,
      audience: client.client_id,
    })
  await expect(verifyAt(a, a.issuer)).resolves.toBeTruthy()
  await expect(verifyAt(b, b.issuer)).rejects.toThrow()
  await expect(verifyAt(a, b.issuer)).rejects.toThrow()
  const kids = async (tenant: ProjectAuth) =>
    ((await (await fetch(`${tenant.issuer}/jwks`)).json()) as JSONWebKeySet).keys.map((key) => key.kid)
  const [kidsA, kidsB] = await Promise.all([kids(a), kids(b)])
  expect(kidsB.length).toBeGreaterThan(0)
  expect(kidsA.some((kid) => kidsB.includes(kid))).toBe(false)

  // An authorization request at B with A's client never reaches the application with a code.
  const authorizeAtB = await startSignIn(atB)
  await page.goto(authorizeAtB.url)
  expect(page.url()).not.toMatch(/[?&]code=/)
  expect(page.url().startsWith(APP)).toBe(false)

  // A's logout hint at B is refused, and A's session is left alone.
  await page.goto(oidc.buildEndSessionUrl(atB, { id_token_hint: idToken }).href)
  await expect(page).toHaveURL(`${b.issuer}/signed-out?error=invalid`)
  await expect(page.getByRole("heading", { level: 1, name: "You were not signed out" })).toBeVisible()
  expect((await signedInAgain()).access_token).toBeTruthy()
})

test("the application signs the user out of the hosted session", async () => {
  const parameters = {
    id_token_hint: lastIdToken,
    post_logout_redirect_uri: `${APP}/signed-out`,
    state: "bye",
  }
  await page.goto(oidc.buildEndSessionUrl(config, parameters).href)
  await expect(page).toHaveURL(`${APP}/signed-out?state=bye`)
  const next = await startSignIn()
  await page.goto(next.url)
  await expect(page).toHaveURL((url) => url.href.startsWith(`${a.issuer}/sign-in?`))
})

test("Auth.js signs the user in through the hosted sign-in page", async ({ browser }) => {
  const registered = await a.createOAuthClient({
    client_name: "Interop Auth.js",
    redirect_uris: [`${AUTHJS}/auth/callback/ezauth`],
    token_endpoint_auth_method: "client_secret_basic",
    grant_types: ["authorization_code"],
  })
  const authjs: AuthConfig = {
    basePath: "/auth",
    secret: randomToken(32),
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
      },
    ],
  }
  // A Node server that hands /auth/* to Auth.js, as a Next.js route handler would.
  await listen(new URL(AUTHJS).port, async (request, response) => {
    if (!request.url?.startsWith("/auth")) return html(response, "Dashboard")
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    const headers = new Headers()
    for (const [name, value] of Object.entries(request.headers)) {
      for (const item of Array.isArray(value) ? value : value ? [value] : []) headers.append(name, item)
    }
    const method = request.method ?? "GET"
    const body = method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks)
    const answer = await Auth(new Request(`${AUTHJS}${request.url}`, { method, headers, body }), authjs)
    response.statusCode = answer.status
    answer.headers.forEach((value, name) => {
      if (name !== "set-cookie") response.setHeader(name, value)
    })
    const cookies = answer.headers.getSetCookie()
    if (cookies.length) response.setHeader("set-cookie", cookies)
    response.end(Buffer.from(await answer.arrayBuffer()))
  })

  // A new browser: no hosted session yet.
  const visitor = await browser.newContext()
  const tab = await visitor.newPage()
  await tab.goto(`${AUTHJS}/auth/signin?callbackUrl=${encodeURIComponent(`${AUTHJS}/dashboard`)}`)
  await tab.getByRole("button", { name: "Sign in with EZ Auth" }).click()
  await expect(tab).toHaveURL((url) => url.href.startsWith(`${a.issuer}/sign-in?`))
  await expect(tab.getByText("to continue to Interop Auth.js")).toBeVisible()
  await tab.getByLabel("Email").fill(email)
  await tab.getByLabel("Password", { exact: true }).fill(password)
  await tab.getByRole("button", { name: "Continue" }).click()
  await expect(tab).toHaveURL(`${AUTHJS}/dashboard`)
  const session = (await (await tab.request.get(`${AUTHJS}/auth/session`)).json()) as {
    user?: { email?: string }
  }
  expect(session.user?.email).toBe(email)
  await visitor.close()
})
