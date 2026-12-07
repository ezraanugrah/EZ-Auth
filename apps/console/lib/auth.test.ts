/**
 * Console sign-in (Roadmap 2.1) through the real Better Auth instance and a real PostgreSQL database.
 * GitHub's endpoints are replaced by a stub; everything else runs as in production, over HTTPS URLs so the
 * production cookie settings apply.
 *
 * Needs TEST_DATABASE_URL (a `*_test` database; migrations are applied, nothing is dropped).
 */
import { randomToken } from "@ezauth/crypto"
import { consoleTables } from "@ezauth/db"
import { runMigrations } from "@ezauth/db/migrate"
import { eq, like } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import pg from "pg"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { type ConsoleAuth, type ConsoleAuthOptions, type ConsoleEmail, createConsoleAuth } from "./auth.ts"

const url = process.env.TEST_DATABASE_URL
if (!url && process.env.CI) throw new Error("TEST_DATABASE_URL must be set in CI")

const BASE = "https://console.ezauth.test"
const DOMAIN = "console-test.example"
const PASSWORD = "correct horse battery staple"

describe.skipIf(!url)("console sign-in", () => {
  const pool = new pg.Pool({ connectionString: url, max: 4 })
  const db = drizzle({ client: pool })
  const mail: ConsoleEmail[] = []
  const build = (options: Partial<ConsoleAuthOptions> = {}) =>
    createConsoleAuth({
      db,
      baseURL: BASE,
      masterSecret: "test-master-secret-not-used-anywhere-else",
      sendEmail: async (message) => {
        mail.push(message)
      },
      rateLimit: false,
      ...options,
    })
  const auth = build()

  let address = 0
  const nextIp = () => `203.0.113.${(++address % 250) + 1}`
  const newEmail = () => `dev-${randomToken(6).toLowerCase()}@${DOMAIN}`

  interface CallOptions {
    body?: unknown
    cookie?: string
    ip?: string
  }
  /** A request to the console's auth API, as the browser on the console's origin sends it. */
  const call = (instance: ConsoleAuth, path: string, options: CallOptions = {}) => {
    const origin = instance.options.baseURL as string
    const headers = new Headers({ "x-forwarded-for": options.ip ?? nextIp(), origin })
    if (options.cookie) headers.set("cookie", options.cookie)
    if (options.body !== undefined) headers.set("content-type", "application/json")
    const target = path.startsWith("http") ? path : `${origin}/api/auth${path}`
    return instance.handler(
      new Request(target, {
        method: options.body === undefined ? "GET" : "POST",
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      }),
    )
  }
  const cookiesOf = (response: Response) =>
    response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0])
      .join("; ")
  const sessionCookie = (response: Response) =>
    response.headers.getSetCookie().find((cookie) => cookie.includes(".session_token="))
  const lastMail = (to: string, kind: ConsoleEmail["kind"]) =>
    mail.findLast((m) => m.to === to && m.kind === kind)

  /** Signs up and opens the verification link; returns the session cookie from the verification. */
  async function verifiedDeveloper(email = newEmail(), instance = auth) {
    expect(
      (
        await call(instance, "/sign-up/email", {
          body: { email, password: PASSWORD, name: "Dev", callbackURL: "/verify-email" },
        })
      ).status,
    ).toBe(200)
    const link = lastMail(email, "verify-email")
    expect(link).toBeDefined()
    const verified = await call(instance, link?.url as string)
    expect(verified.status).toBe(302)
    return { email, cookie: cookiesOf(verified) }
  }

  beforeAll(async () => {
    await runMigrations(url as string)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  afterAll(async () => {
    await db.delete(consoleTables.user).where(like(consoleTables.user.email, `%@${DOMAIN}`))
    await db.delete(consoleTables.rateLimit).where(like(consoleTables.rateLimit.key, "203.0.113.%"))
    await pool.end()
  })

  it("signs up with Argon2id and holds sign-in until the email is verified", async () => {
    const email = newEmail()
    const signUp = await call(auth, "/sign-up/email", {
      body: { email, password: PASSWORD, name: "Dev", callbackURL: "/verify-email" },
    })
    expect(signUp.status).toBe(200)
    expect(((await signUp.json()) as { token: unknown }).token).toBeNull()
    expect(sessionCookie(signUp)).toBeUndefined()

    const [user] = await db.select().from(consoleTables.user).where(eq(consoleTables.user.email, email))
    expect(user?.emailVerified).toBe(false)
    const [account] = await db
      .select()
      .from(consoleTables.account)
      .where(eq(consoleTables.account.userId, user?.id as string))
    expect(account?.password).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)

    const early = await call(auth, "/sign-in/email", { body: { email, password: PASSWORD } })
    expect(early.status).toBe(403)
    expect(((await early.json()) as { code: string }).code).toBe("EMAIL_NOT_VERIFIED")
    expect(sessionCookie(early)).toBeUndefined()

    const link = lastMail(email, "verify-email")
    expect(link?.url.startsWith(`${BASE}/api/auth/verify-email?token=`)).toBe(true)
    expect(new URL(link?.url as string).searchParams.get("callbackURL")).toBe("/verify-email")
    const verified = await call(auth, link?.url as string)
    expect(verified.status).toBe(302)
    expect(verified.headers.get("location")).toBe("/verify-email")

    const cookie = sessionCookie(verified) as string
    expect(cookie).toMatch(/^__Host-ez_console\.session_token=/)
    expect(cookie).toMatch(/;\s*Secure/i)
    expect(cookie).toMatch(/;\s*HttpOnly/i)
    expect(cookie).toMatch(/;\s*SameSite=Lax/i)
    expect(cookie).toMatch(/;\s*Path=\/(;|$)/)
    expect(cookie).not.toMatch(/Domain=/i)

    const session = await call(auth, "/get-session", { cookie: cookiesOf(verified) })
    expect(((await session.json()) as { user?: { email?: string } }).user?.email).toBe(email)
    expect(lastMail(email, "verify-email")).toBe(link)
  })

  it("answers the same whether or not an email has an account", async () => {
    const { email } = await verifiedDeveloper()
    const unknown = newEmail()
    const sent = mail.length

    const again = await call(auth, "/sign-up/email", {
      body: { email, password: "another password", name: "X" },
    })
    const fresh = await call(auth, "/sign-up/email", {
      body: { email: unknown, password: PASSWORD, name: "X" },
    })
    expect([again.status, fresh.status]).toEqual([200, 200])
    type SignUpAnswer = { token: unknown; user: Record<string, unknown> }
    const againBody = (await again.json()) as SignUpAnswer
    const freshBody = (await fresh.json()) as SignUpAnswer
    expect(againBody.token).toBeNull()
    expect(Object.keys(againBody.user).sort()).toEqual(Object.keys(freshBody.user).sort())
    // Only the new address got an email; the existing account's password did not change.
    expect(mail.slice(sent).map((m) => m.to)).toEqual([unknown])
    expect((await call(auth, "/sign-in/email", { body: { email, password: PASSWORD } })).status).toBe(200)

    const wrong = await call(auth, "/sign-in/email", { body: { email, password: "wrong password" } })
    const nobody = await call(auth, "/sign-in/email", { body: { email: newEmail(), password: PASSWORD } })
    expect([wrong.status, nobody.status]).toEqual([401, 401])
    expect(await wrong.json()).toEqual(await nobody.json())

    const resetKnown = await call(auth, "/request-password-reset", {
      body: { email, redirectTo: "/reset-password" },
    })
    const resetUnknown = await call(auth, "/request-password-reset", {
      body: { email: newEmail(), redirectTo: "/reset-password" },
    })
    expect([resetKnown.status, resetUnknown.status]).toEqual([200, 200])
    expect(await resetKnown.json()).toEqual(await resetUnknown.json())

    const resend = await call(auth, "/send-verification-email", { body: { email: newEmail() } })
    expect(resend.status).toBe(200)
  })

  it("sends emails in the background, so answers never wait for the mail server", async () => {
    const tasks: Promise<unknown>[] = []
    let deliver = () => {}
    const delivered = new Promise<void>((resolve) => {
      deliver = resolve
    })
    const slowMail: ConsoleEmail[] = []
    const background = build({
      // A mail server that does not answer until the test lets it.
      sendEmail: async (message) => {
        await delivered
        slowMail.push(message)
      },
      backgroundTasks: (task) => {
        tasks.push(task)
      },
    })
    const email = newEmail()
    const signUp = call(background, "/sign-up/email", {
      body: { email, password: PASSWORD, name: "Dev", callbackURL: "/verify-email" },
    })
    const reset = signUp.then(() =>
      call(background, "/request-password-reset", { body: { email, redirectTo: "/reset-password" } }),
    )
    const answers = await Promise.all([signUp, reset])
    expect(answers.map((answer) => answer.status)).toEqual([200, 200])
    expect(slowMail).toEqual([])
    expect(tasks.length).toBeGreaterThan(0)

    deliver()
    await Promise.all(tasks)
    expect(slowMail.map((m) => m.kind)).toContain("verify-email")
  })

  it("resets the password by email and signs out every session", async () => {
    const { email, cookie: first } = await verifiedDeveloper()
    const second = cookiesOf(await call(auth, "/sign-in/email", { body: { email, password: PASSWORD } }))

    await call(auth, "/request-password-reset", { body: { email, redirectTo: "/reset-password" } })
    const link = lastMail(email, "reset-password")
    expect(link?.url.startsWith(`${BASE}/api/auth/reset-password/`)).toBe(true)
    const landing = await call(auth, link?.url as string)
    expect(landing.status).toBe(302)
    const token = new URL(landing.headers.get("location") as string, BASE).searchParams.get("token") as string
    expect(token).toBeTruthy()

    const newPassword = "a brand new passphrase"
    expect((await call(auth, "/reset-password", { body: { newPassword, token } })).status).toBe(200)
    for (const cookie of [first, second]) {
      expect(await (await call(auth, "/get-session", { cookie })).json()).toBeNull()
    }
    expect((await call(auth, "/sign-in/email", { body: { email, password: PASSWORD } })).status).toBe(401)
    expect((await call(auth, "/sign-in/email", { body: { email, password: newPassword } })).status).toBe(200)
    const reused = await call(auth, "/reset-password", { body: { newPassword: "yet another one", token } })
    expect(reused.status).toBe(400)
  })

  it("rate-limits sign-in per IP, counting in console.rate_limit", async () => {
    const limited = build({ rateLimit: true })
    const ip = nextIp()
    const statuses: number[] = []
    for (let i = 0; i < 11; i++) {
      const response = await call(limited, "/sign-in/email", {
        body: { email: newEmail(), password: PASSWORD },
        ip,
      })
      statuses.push(response.status)
    }
    expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true)
    expect(statuses[10]).toBe(429)
    const rows = await db
      .select()
      .from(consoleTables.rateLimit)
      .where(like(consoleTables.rateLimit.key, `${ip}%`))
    expect(rows.length).toBeGreaterThan(0)
  })

  /** Replaces GitHub's token and user endpoints for one sign-in. */
  let githubIds = 4000
  function stubGitHub(email: string, verified: boolean) {
    const id = ++githubIds
    const realFetch = globalThis.fetch
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
      if (target.startsWith("https://github.com/login/oauth/access_token")) {
        return Response.json({
          access_token: "gho_stub",
          token_type: "bearer",
          scope: "read:user,user:email",
        })
      }
      if (target === "https://api.github.com/user") {
        return Response.json({ id, login: `octodev${id}`, name: "Octo Dev", email, avatar_url: null })
      }
      if (target === "https://api.github.com/user/emails") {
        return Response.json([{ email, primary: true, verified }])
      }
      return realFetch(input, init)
    })
    return String(id)
  }

  /** Starts GitHub sign-in, then comes back from GitHub with a code. */
  async function githubSignIn(instance: ConsoleAuth) {
    const start = await call(instance, "/sign-in/social", {
      body: { provider: "github", callbackURL: "/dashboard", errorCallbackURL: "/sign-in" },
    })
    expect(start.status).toBe(200)
    const { url: authorize } = (await start.json()) as { url: string }
    const authorizeUrl = new URL(authorize)
    expect(authorizeUrl.origin + authorizeUrl.pathname).toBe("https://github.com/login/oauth/authorize")
    expect(authorizeUrl.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/callback/github`)
    const state = authorizeUrl.searchParams.get("state") as string
    return call(instance, `/callback/github?code=stub-code&state=${encodeURIComponent(state)}`, {
      cookie: cookiesOf(start),
    })
  }

  it("signs in with GitHub and stores no GitHub tokens", async () => {
    const github = build({ github: { clientId: "Iv1.stub", clientSecret: "stub-secret" } })
    const email = newEmail()
    const githubId = stubGitHub(email, true)
    const back = await githubSignIn(github)
    expect(back.status).toBe(302)
    expect(back.headers.get("location")).toBe("/dashboard")
    expect(sessionCookie(back)).toMatch(/^__Host-ez_console\.session_token=/)

    const [user] = await db.select().from(consoleTables.user).where(eq(consoleTables.user.email, email))
    expect(user?.emailVerified).toBe(true)
    const [account] = await db
      .select()
      .from(consoleTables.account)
      .where(eq(consoleTables.account.userId, user?.id as string))
    expect(account).toMatchObject({ providerId: "github", accountId: githubId })
    expect([account?.accessToken, account?.refreshToken, account?.idToken]).toEqual([null, null, null])
  })

  it("never links GitHub to an account whose email is not verified", async () => {
    const github = build({ github: { clientId: "Iv1.stub", clientSecret: "stub-secret" } })
    // Someone registers the victim's address with a password, but cannot verify it.
    const email = newEmail()
    await call(github, "/sign-up/email", { body: { email, password: PASSWORD, name: "Squatter" } })
    stubGitHub(email, true)
    const back = await githubSignIn(github)
    expect(back.status).toBe(302)
    const location = new URL(back.headers.get("location") as string, BASE)
    expect(location.pathname).toBe("/sign-in")
    expect(location.searchParams.get("error")).toBe("account_not_linked")
    expect(sessionCookie(back)).toBeUndefined()

    const [user] = await db.select().from(consoleTables.user).where(eq(consoleTables.user.email, email))
    expect(user?.emailVerified).toBe(false)
    const accounts = await db
      .select()
      .from(consoleTables.account)
      .where(eq(consoleTables.account.userId, user?.id as string))
    expect(accounts.map((account) => account.providerId)).toEqual(["credential"])
  })

  it("serves no team endpoints yet, keeps telemetry off and uses plain cookie names over HTTP", async () => {
    expect((await call(auth, "/organization/create", { body: { name: "T", slug: "t" } })).status).toBe(404)
    expect(auth.options.telemetry?.enabled).toBe(false)

    const local = build({ baseURL: "http://localhost:3000" })
    const { email } = await verifiedDeveloper(newEmail(), local)
    const signIn = await call(local, "/sign-in/email", { body: { email, password: PASSWORD } })
    const cookie = sessionCookie(signIn) as string
    expect(cookie).toMatch(/^ez_console\.session_token=/)
    expect(cookie).not.toMatch(/;\s*Secure/i)
  })
})
