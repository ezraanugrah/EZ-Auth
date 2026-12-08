/**
 * The console's server-side auth: one Better Auth instance per server process, created on the first
 * request, so `next build` needs neither secrets nor a database.
 */

import { existsSync } from "node:fs"
import { appendFile, mkdir } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { parseEnv, secretString, z } from "@ezauth/config"
import { createSecretBox, type SecretBox } from "@ezauth/crypto"
import { type IdentityDatabase, identityDatabase } from "@ezauth/db"
import { createSmtpMailer, type Mailer, renderAuthEmail, smtpConfigFromEnv } from "@ezauth/email"
import { createTenantRuntime, projectLoader, type TenantRuntime } from "@ezauth/tenancy"
import { attachDatabasePool, waitUntil } from "@vercel/functions"
import { drizzle } from "drizzle-orm/node-postgres"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import pg from "pg"
import { cache } from "react"
import {
  type ConsoleAuth,
  type ConsoleEmail,
  consolePaths,
  createConsoleAuth,
  EMAIL_LINK_MINUTES,
} from "./auth.ts"

/**
 * The console's public origin: CONSOLE_URL when set, otherwise the Vercel URL of this deployment (the
 * stable production domain in production).
 */
export function consoleOrigin(env: Record<string, string | undefined> = process.env): string {
  if (env.CONSOLE_URL) return new URL(env.CONSOLE_URL).origin
  const host =
    env.VERCEL_ENV === "production"
      ? env.VERCEL_PROJECT_PRODUCTION_URL
      : (env.VERCEL_BRANCH_URL ?? env.VERCEL_URL)
  if (host) return `https://${host}`
  throw new Error("Invalid environment:\n  CONSOLE_URL: required outside Vercel")
}

/** Where development emails are kept (git-ignored), so the end-to-end tests can open the links. */
export const DEV_MAILBOX = resolve(process.cwd(), "../../.ezauth-dev/mail.jsonl")

/**
 * How the console sends its emails. Locally (and in tests) they go to the development mailbox and are
 * never sent. In production they go over SMTP when SMTP_* is set (ADR 014). Links are bearer secrets:
 * they are never logged in production, and neither are the addresses.
 */
function emailSender(mailer: Mailer | undefined) {
  return async (message: ConsoleEmail) => {
    if (process.env.NODE_ENV !== "production") {
      console.info(`[email] ${message.kind} for ${message.to}: ${message.url}`)
      await mkdir(dirname(DEV_MAILBOX), { recursive: true })
      await appendFile(DEV_MAILBOX, `${JSON.stringify({ ...message, at: new Date().toISOString() })}\n`)
      return
    }
    if (!mailer) {
      console.warn(`[email] not sent, SMTP is not configured (${message.kind})`)
      return
    }
    const email = renderAuthEmail({
      kind: message.kind,
      productName: "EZ Auth",
      url: message.url,
      expiresInMinutes: EMAIL_LINK_MINUTES,
    })
    await mailer.send({ to: message.to, ...email })
    console.info(`[email] sent (${message.kind})`)
  }
}

const authEnv = {
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  EZAUTH_SECRET: secretString,
  GITHUB_CLIENT_ID: z.string().min(1).optional(),
  GITHUB_CLIENT_SECRET: z.string().min(1).optional(),
}

let rootEnvLoaded = false
/** Locally the apps share the repository's .env (Vercel injects its own variables). */
function loadRootEnv() {
  if (rootEnvLoaded) return
  rootEnvLoaded = true
  const rootEnv = resolve(process.cwd(), "../../.env")
  if (!process.env.VERCEL && existsSync(rootEnv)) process.loadEnvFile(rootEnv)
}

/**
 * Whether this deployment has what sign-in needs (a database and EZAUTH_SECRET). Until it does, the auth
 * pages say so instead of failing. Checks the variables without reading their values into any message.
 */
export function authConfigured(): boolean {
  loadRootEnv()
  return z.object(authEnv).safeParse(process.env).success
}

let sharedPool: pg.Pool | undefined

/** One connection pool per server process, shared by sign-in and the console's data. */
function consolePool(databaseUrl: string): pg.Pool {
  if (sharedPool) return sharedPool
  sharedPool = new pg.Pool({
    connectionString: databaseUrl,
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    application_name: "ezauth-console",
  })
  // On Vercel, closes idle connections before a function instance is suspended (no-op elsewhere).
  attachDatabasePool(sharedPool)
  return sharedPool
}

let instance: ConsoleAuth | undefined

export function consoleAuth(): ConsoleAuth {
  if (instance) return instance
  loadRootEnv()
  const env = parseEnv(authEnv)
  const smtp = smtpConfigFromEnv()
  instance = createConsoleAuth({
    db: drizzle({ client: consolePool(env.DATABASE_URL) }),
    baseURL: consoleOrigin(),
    masterSecret: env.EZAUTH_SECRET,
    sendEmail: emailSender(smtp ? createSmtpMailer(smtp) : undefined),
    // Emails are sent after the answer, kept alive by waitUntil on Vercel (outside Vercel they just run).
    backgroundTasks: waitUntil,
    github:
      env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
        ? { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET }
        : undefined,
  })
  return instance
}

const dataEnv = { ...authEnv, AUTH_URL: z.url({ protocol: /^https?$/ }) }

/** Whether projects can be managed: sign-in is set up and AUTH_URL names the hosted auth app. */
export function projectsConfigured(): boolean {
  loadRootEnv()
  return z.object(dataEnv).safeParse(process.env).success
}

let data: { db: IdentityDatabase; runtime: TenantRuntime; authUrl: string } | undefined

/**
 * The console's data access: the database (console tables, and identity tables by project only) and a
 * tenant runtime that registers applications in projects (ADR 002, finding 4). Issuers live on AUTH_URL.
 */
export function consoleData() {
  if (data) return data
  loadRootEnv()
  const env = parseEnv(dataEnv)
  const db = identityDatabase(consolePool(env.DATABASE_URL))
  const authUrl = new URL(env.AUTH_URL).origin
  const runtime = createTenantRuntime({
    db,
    authUrl,
    masterSecret: env.EZAUTH_SECRET,
    // The console only registers applications; project emails are sent by the hosted auth app.
    sendEmail: async () => {},
    loadProject: projectLoader(db),
    cacheSize: 10,
  })
  data = { db, runtime, authUrl }
  return data
}

let box: SecretBox | null | undefined

/**
 * The encryption of stored secrets (ADR 009) from EZAUTH_ENCRYPTION_KEYS, or null when it is missing or
 * not valid: projects' social credentials cannot be saved then. The keys never appear in a message.
 */
export function secretBox(): SecretBox | null {
  if (box !== undefined) return box
  loadRootEnv()
  const keys = process.env.EZAUTH_ENCRYPTION_KEYS
  box = null
  if (keys) {
    try {
      box = createSecretBox(keys)
    } catch {
      console.warn("[config] EZAUTH_ENCRYPTION_KEYS is set but not valid; social credentials are off")
    }
  }
  return box
}

/** Whether GitHub sign-in is configured (the owner's GitHub OAuth app). */
export function githubEnabled(): boolean {
  return "github" in (consoleAuth().options.socialProviders ?? {})
}

/** The signed-in developer's session, or null. Read once per request, however many components ask. */
export const getSession = cache(async () => {
  if (!authConfigured()) return null
  return consoleAuth().api.getSession({ headers: await headers() })
})

/**
 * The session of a signed-in page; signed-out visitors go to sign-in. Every page calls it itself, because a
 * layout does not run again when the browser moves between its pages.
 */
export async function requireSession() {
  const session = await getSession()
  if (!session) redirect(consolePaths.signIn)
  return session
}
