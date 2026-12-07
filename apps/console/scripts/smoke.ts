// End-to-end check of a running console (local or deployed) over real HTTP: developer sign-up, the 403
// before verification, email verification, the session cookie, sign-out and password reset.
//
//   CONSOLE_URL=<origin> DATABASE_URL=<same database> EZAUTH_SECRET=<same secret> \
//     [SMOKE_EMAIL=you@gmail.com] node apps/console/scripts/smoke.ts
//
// The links are produced by a local instance of the console's auth (same database and master secret) and
// opened on the deployment, so the test does not depend on reading an inbox. The developer it creates is
// deleted at the end.
//
// When the deployment sends real email (SMTP_* set), its sign-up sends one verification email. Set
// SMOKE_EMAIL to an inbox you own: the test signs up as you+smoke-<random>@… so that email arrives there
// instead of bouncing off example.com.
import { parseEnv, secretString, z } from "@ezauth/config"
import { randomToken } from "@ezauth/crypto"
import { drizzle } from "drizzle-orm/node-postgres"
import pg from "pg"
import { type ConsoleEmail, createConsoleAuth } from "../lib/auth.ts"

const env = parseEnv({
  CONSOLE_URL: z.url(),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  EZAUTH_SECRET: secretString,
  SMOKE_EMAIL: z.email().optional(),
})
const origin = new URL(env.CONSOLE_URL).origin
const secure = origin.startsWith("https://")

let step = 0
const ok = (message: string) => console.info(`  ✓ ${String(++step).padStart(2)} ${message}`)
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Check failed: ${message}`)
}
const send = (path: string, init: { body?: unknown; cookie?: string } = {}) => {
  const headers = new Headers({ origin })
  if (init.cookie) headers.set("cookie", init.cookie)
  if (init.body !== undefined) headers.set("content-type", "application/json")
  return fetch(path.startsWith("http") ? path : `${origin}/api/auth${path}`, {
    method: init.body === undefined ? "GET" : "POST",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    redirect: "manual",
  })
}
const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ")
const sessionCookie = (response: Response) =>
  response.headers.getSetCookie().find((cookie) => cookie.includes(".session_token="))

const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 2 })
const mail: ConsoleEmail[] = []
const local = createConsoleAuth({
  db: drizzle({ client: pool }),
  baseURL: origin,
  masterSecret: env.EZAUTH_SECRET,
  sendEmail: async (message) => {
    mail.push(message)
  },
  rateLimit: false,
})
const tag = `smoke-${randomToken(6).toLowerCase()}`
const [inbox, inboxDomain] = env.SMOKE_EMAIL?.split("@") ?? []
const email = (
  inbox && inboxDomain ? `${inbox.split("+")[0]}+${tag}@${inboxDomain}` : `${tag}@example.com`
).toLowerCase()
const password = randomToken(18)

try {
  console.info(`Console smoke test: ${origin}`)
  let response = await fetch(`${origin}/api/health`)
  check(response.status === 200, "health answers 200")
  ok("health 200")

  response = await fetch(`${origin}/sign-in`)
  const page = await response.text()
  check(response.status === 200 && !page.includes("Sign-in is not set up yet"), "sign-in is configured")
  ok("sign-in page is configured")

  response = await send("/sign-up/email", {
    body: { email, password, name: "Smoke", callbackURL: "/verify-email" },
  })
  check(response.status === 200, `sign-up works (got ${response.status})`)
  check(!sessionCookie(response), "no session before verification")
  ok("sign-up (Argon2id on the server), no session yet")

  response = await send("/sign-in/email", { body: { email, password } })
  check(response.status === 403, `sign-in waits for verification (got ${response.status})`)
  ok("sign-in refused until the email is verified (403)")

  await local.api.sendVerificationEmail({ body: { email, callbackURL: "/verify-email" } })
  const verify = mail.findLast((m) => m.kind === "verify-email" && m.to === email)
  check(verify, "a verification link was produced")
  check(
    verify.url.startsWith(`${origin}/api/auth/verify-email`),
    "verification link points at the deployment",
  )
  response = await send(verify.url)
  check(response.status === 302 && response.headers.get("location") === "/verify-email", "email verified")
  const verifiedCookie = sessionCookie(response)
  check(verifiedCookie, "verification signs the developer in")
  if (secure) {
    check(verifiedCookie.startsWith("__Host-ez_console.session_token="), "__Host- cookie")
    check(/;\s*Secure/i.test(verifiedCookie) && /;\s*HttpOnly/i.test(verifiedCookie), "Secure, HttpOnly")
    check(/;\s*Path=\/(;|$)/.test(verifiedCookie) && !/Domain=/i.test(verifiedCookie), "Path=/, no Domain")
  }
  ok(
    `email verified through the deployment: ${verifiedCookie.split("=")[0]}${secure ? "; Secure" : ""}; HttpOnly; Path=/`,
  )

  const cookie = cookiesOf(response)
  response = await send("/get-session", { cookie })
  const session = (await response.json()) as { user?: { email?: string } } | null
  check(session?.user?.email === email, "the session belongs to the developer")
  response = await fetch(`${origin}/dashboard`, { headers: { cookie }, redirect: "manual" })
  check(
    response.status === 200 && (await response.text()).includes(email),
    "the dashboard shows the developer",
  )
  ok("session read back; dashboard shows the developer")

  response = await send("/sign-out", { body: {}, cookie })
  check(response.status === 200, "sign-out works")
  response = await send("/get-session", { cookie })
  check((await response.json()) === null, "the session is gone after sign-out")
  ok("signed out")

  const other = cookiesOf(await send("/sign-in/email", { body: { email, password } }))
  await local.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } })
  const reset = mail.findLast((m) => m.kind === "reset-password" && m.to === email)
  check(reset, "a reset link was produced")
  check(reset.url.startsWith(`${origin}/api/auth/reset-password/`), "reset link points at the deployment")
  response = await send(reset.url)
  const token = new URL(response.headers.get("location") ?? "", origin).searchParams.get("token")
  check(response.status === 302 && token, "the reset link lands on the reset page with a token")
  const newPassword = randomToken(18)
  response = await send("/reset-password", { body: { newPassword, token } })
  check(response.status === 200, `password reset (got ${response.status})`)
  check((await (await send("/get-session", { cookie: other })).json()) === null, "other sessions revoked")
  check((await send("/sign-in/email", { body: { email, password } })).status === 401, "old password refused")
  check(
    (await send("/sign-in/email", { body: { email, password: newPassword } })).status === 200,
    "new works",
  )
  ok("password reset through the deployment; other sessions signed out")

  console.info("All checks passed.")
} finally {
  const context = await local.$context
  const found = await context.internalAdapter.findUserByEmail(email)
  if (found)
    await context.internalAdapter.deleteUser(found.user.id).catch((e) => console.error("Cleanup:", e))
  await pool.end()
}
