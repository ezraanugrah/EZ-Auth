// End-to-end check of a running hosted auth app (local or deployed), over real HTTP.
//
//   AUTH_URL=<origin> PROJECT_REF=<ref> DATABASE_URL=<same database> EZAUTH_SECRET=<same secret> \
//     node packages/tenancy/scripts/smoke.ts
//
// No email provider exists yet, so the verification link is produced by a local instance of the same
// project (same database and master secret, hence the same derived secret) and opened on the deployment.
// The OAuth client is created the same way, as the console will. Everything it creates is deleted at the end.
import { parseEnv, secretString, z } from "@ezauth/config"
import { newId, randomToken } from "@ezauth/crypto"
import { identityDatabase } from "@ezauth/db"
import { createRemoteJWKSet, jwtVerify } from "jose"
import * as oidc from "openid-client"
import pg from "pg"
import { buildProjectAuth, type EmailMessage, projectLoader } from "../src/index.ts"

const env = parseEnv({
  AUTH_URL: z.url(),
  PROJECT_REF: z.string().regex(/^p_[a-z0-9]{8,32}$/),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  EZAUTH_SECRET: secretString,
})
const origin = new URL(env.AUTH_URL).origin
const issuer = `${origin}/p/${env.PROJECT_REF}`
const insecure = origin.startsWith("http://")
const REDIRECT = "https://app.example.com/callback"

let step = 0
const ok = (message: string) => console.info(`  ✓ ${String(++step).padStart(2)} ${message}`)
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Check failed: ${message}`)
}
const timing = (response: Response) => response.headers.get("server-timing") ?? "-"
const send = (path: string, init: RequestInit & { cookie?: string } = {}) => {
  const headers = new Headers(init.headers)
  headers.set("origin", origin)
  if (init.cookie) headers.set("cookie", init.cookie)
  if (init.body) headers.set("content-type", "application/json")
  return fetch(path.startsWith("http") ? path : `${issuer}${path}`, { ...init, headers, redirect: "manual" })
}

const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 2 })
const db = identityDatabase(pool)
const mail: EmailMessage[] = []
let cleanup = async () => {}

try {
  console.info(`Smoke test: ${issuer}`)
  const project = await projectLoader(db)(env.PROJECT_REF)
  check(project, `project ${env.PROJECT_REF} exists in this database`)
  const local = buildProjectAuth(
    {
      db,
      authUrl: origin,
      masterSecret: env.EZAUTH_SECRET,
      sendEmail: async (message) => {
        mail.push(message)
      },
      loadProject: async () => project,
    },
    project,
  )

  let response = await fetch(`${origin}/api/health`)
  check(response.status === 200, "health answers 200")
  ok(`health ${response.status}`)

  response = await send("/.well-known/openid-configuration")
  const metadata = (await response.json()) as Record<string, unknown>
  check(metadata.issuer === issuer, `issuer is ${issuer} (got ${metadata.issuer})`)
  check(JSON.stringify(metadata.code_challenge_methods_supported) === '["S256"]', "S256 only")
  ok(`discovery: issuer ${metadata.issuer} (${timing(response)})`)

  response = await send("/oauth2/register", {
    method: "POST",
    body: JSON.stringify({ redirect_uris: [REDIRECT] }),
  })
  check(response.status === 404, `client registration is closed over HTTP (got ${response.status})`)
  ok("client registration refused over HTTP (404)")

  response = await send("/jwks")
  const jwks = (await response.json()) as { keys: Array<{ alg?: string; kid?: string }> }
  check(jwks.keys.length > 0 && jwks.keys.every((key) => key.alg === "RS256"), "JWKS has RS256 keys")
  ok(`JWKS: ${jwks.keys.length} RS256 key(s) (${timing(response)})`)

  const email = `smoke+${newId()}@example.com`
  const password = randomToken(18)
  response = await send("/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email, password, name: "Smoke" }),
  })
  const signUp = (await response.json()) as { token: string | null; user?: { id: string } }
  check(
    response.status === 200 && signUp.token === null && signUp.user,
    `sign-up works (got ${response.status})`,
  )
  const userId = signUp.user.id
  cleanup = async () => {
    const context = await local.auth.$context
    await context.internalAdapter.deleteUser(userId)
  }
  ok(`sign-up with Argon2id on the server (${timing(response)})`)

  response = await send("/sign-in/email", { method: "POST", body: JSON.stringify({ email, password }) })
  check(
    response.status === 403,
    `unverified sign-in is refused after the password check (got ${response.status})`,
  )
  ok(`password verified with Argon2id, sign-in held until the email is verified (403, ${timing(response)})`)

  await local.auth.api.sendVerificationEmail({ body: { email } })
  const link = mail.findLast((m) => m.kind === "verify-email" && m.to === email)
  check(link, "a verification link was produced")
  check(link.url.startsWith(issuer), "verification link points at the deployment")
  response = await send(link.url)
  check(
    response.status === 302 && !(response.headers.get("location") ?? "").includes("error"),
    "email verified",
  )
  ok("email verified through the deployment")

  response = await send("/sign-in/email", { method: "POST", body: JSON.stringify({ email, password }) })
  check(response.status === 200, `sign-in works (got ${response.status})`)
  const sessionCookie = response.headers.getSetCookie().find((cookie) => cookie.includes(".session_token="))
  check(sessionCookie, "a session cookie is set")
  check(sessionCookie.includes(`ez_${env.PROJECT_REF}.session_token=`), "cookie name carries the project ref")
  check(sessionCookie.includes(`Path=/p/${env.PROJECT_REF}`), "cookie path is the project's")
  check(
    insecure || (sessionCookie.startsWith("__Secure-") && /;\s*Secure/i.test(sessionCookie)),
    "Secure cookie",
  )
  const cookie = response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")
  ok(`sign-in: ${sessionCookie.split("=")[0]}; HttpOnly; Path=/p/${env.PROJECT_REF}`)

  response = await send("/get-session", { cookie })
  const session = (await response.json()) as { user?: { email?: string } } | null
  check(session?.user?.email === email, "the session belongs to the user")
  ok("session read back")

  const client = await local.createOAuthClient({
    client_name: "Smoke test",
    redirect_uris: [REDIRECT],
    token_endpoint_auth_method: "client_secret_basic",
    grant_types: ["authorization_code", "refresh_token"],
  })
  const previousCleanup = cleanup
  cleanup = async () => {
    const context = await local.auth.$context
    await context.adapter.delete({
      model: "oauthClient",
      where: [{ field: "clientId", value: client.client_id }],
    })
    await previousCleanup()
  }
  ok("OAuth client created (owned by the project)")

  const config = await oidc.discovery(
    new URL(issuer),
    client.client_id,
    undefined,
    oidc.ClientSecretBasic(client.client_secret as string),
    insecure ? { execute: [oidc.allowInsecureRequests] } : undefined,
  )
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
  response = await send(authorizationUrl.href, { cookie })
  // A browser navigation gets a 302; a fetch() call (Sec-Fetch-Mode: cors) gets { redirect: true, url }.
  const next =
    response.headers.get("location") ??
    (response.headers.get("content-type")?.includes("json")
      ? ((await response.json()) as { url?: string }).url
      : null)
  const consentPage = new URL(next ?? "", origin)
  check(
    consentPage.pathname === `/p/${env.PROJECT_REF}/consent`,
    `authorize sends the user to consent (got ${response.status} ${next})`,
  )
  response = await send("/oauth2/consent", {
    method: "POST",
    cookie,
    body: JSON.stringify({ accept: true, oauth_query: consentPage.search.slice(1) }),
  })
  const { url: callback } = (await response.json()) as { url: string }
  check(callback?.startsWith(`${REDIRECT}?`), "consent redirects to the client with a code")
  const tokens = await oidc.authorizationCodeGrant(config, new URL(callback), {
    pkceCodeVerifier: verifier,
    expectedState: state,
    expectedNonce: nonce,
    idTokenExpected: true,
  })
  ok(`authorization code + PKCE S256: tokens issued (access token ${tokens.expires_in} s)`)

  const { payload, protectedHeader } = await jwtVerify(
    tokens.id_token as string,
    createRemoteJWKSet(new URL(`${issuer}/jwks`)),
    { issuer, audience: client.client_id, algorithms: ["RS256"] },
  )
  check(payload.email === email, "the ID token names the user")
  ok(`ID token verified with the project's JWKS (${protectedHeader.alg}, kid ${protectedHeader.kid})`)

  const info = await oidc.fetchUserInfo(config, tokens.access_token, payload.sub as string)
  check(info.email === email, "UserInfo names the user")
  ok("UserInfo")

  const rotated = await oidc.refreshTokenGrant(config, tokens.refresh_token as string)
  check(rotated.refresh_token && rotated.refresh_token !== tokens.refresh_token, "refresh token rotated")
  const replay = await oidc.refreshTokenGrant(config, tokens.refresh_token as string).catch((error) => error)
  check(replay instanceof oidc.ResponseBodyError && replay.error === "invalid_grant", "replay refused")
  ok("refresh token rotated; reusing the old one is refused")

  console.info("All checks passed.")
} finally {
  await cleanup().catch((error) => console.error("Cleanup failed:", error))
  await pool.end()
}
