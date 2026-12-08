/**
 * The hosted auth app's tenant runtime: one per server process, created on the first project request, so
 * `next build` needs neither secrets nor a database.
 */
import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { parseEnv, secretString, z } from "@ezauth/config"
import { createSecretBox, type SecretBox } from "@ezauth/crypto"
import { identityDatabase } from "@ezauth/db"
import { createAuthEmailSender, createSmtpMailer, smtpConfigFromEnv } from "@ezauth/email"
import {
  createTenantRuntime,
  type EmailMessage,
  projectLoader,
  socialCredentialsLoader,
  type TenantRuntime,
} from "@ezauth/tenancy"
import { attachDatabasePool, waitUntil } from "@vercel/functions"
import pg from "pg"

/**
 * The app's public origin, on which every project's issuer is built: AUTH_URL when set, otherwise the
 * Vercel URL of this deployment (the stable production domain in production).
 */
export function publicOrigin(env: Record<string, string | undefined> = process.env): string {
  if (env.AUTH_URL) return new URL(env.AUTH_URL).origin
  const host =
    env.VERCEL_ENV === "production"
      ? env.VERCEL_PROJECT_PRODUCTION_URL
      : (env.VERCEL_BRANCH_URL ?? env.VERCEL_URL)
  if (host) return `https://${host}`
  throw new Error("Invalid environment:\n  AUTH_URL: required outside Vercel")
}

/** Where development emails are kept (git-ignored, shared with the console), so the end-to-end tests can open the links. */
export const DEV_MAILBOX = resolve(process.cwd(), "../../.ezauth-dev/mail.jsonl")

/**
 * Project emails (Roadmap 4.3): to the development mailbox locally, over SMTP in production when SMTP_* is
 * set on this app (ADR 014). The project's name is the sender's name in the subject and text.
 */
function projectEmailSender() {
  const smtp = smtpConfigFromEnv()
  const send = createAuthEmailSender({
    development: process.env.NODE_ENV !== "production",
    mailbox: DEV_MAILBOX,
    mailer: smtp ? createSmtpMailer(smtp) : undefined,
  })
  return (message: EmailMessage) =>
    send({
      kind: message.kind,
      to: message.to,
      url: message.url,
      productName: message.projectName,
      expiresInMinutes: message.expiresInMinutes,
      tags: { projectRef: message.projectRef },
    })
}

/**
 * Decrypts projects' GitHub and Google client secrets (ADR 009) with the same EZAUTH_ENCRYPTION_KEYS as the
 * console. Missing or invalid keys leave social sign-in off; the value never appears in a message.
 */
function secretBox(): SecretBox | null {
  const keys = process.env.EZAUTH_ENCRYPTION_KEYS
  if (!keys) return null
  try {
    return createSecretBox(keys)
  } catch {
    console.warn("[config] EZAUTH_ENCRYPTION_KEYS is set but not valid; social sign-in is off")
    return null
  }
}

let runtime: TenantRuntime | undefined

export function tenantRuntime(): TenantRuntime {
  if (runtime) return runtime
  // Locally the apps share the repository's .env (Vercel injects its own variables).
  const rootEnv = resolve(process.cwd(), "../../.env")
  if (!process.env.VERCEL && existsSync(rootEnv)) process.loadEnvFile(rootEnv)

  const env = parseEnv({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    EZAUTH_SECRET: secretString,
  })
  const pool = new pg.Pool({
    connectionString: env.DATABASE_URL,
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    application_name: "ezauth-auth",
  })
  // On Vercel, closes idle connections before a function instance is suspended (no-op elsewhere).
  attachDatabasePool(pool)
  const db = identityDatabase(pool)
  runtime = createTenantRuntime({
    db,
    authUrl: publicOrigin(),
    masterSecret: env.EZAUTH_SECRET,
    sendEmail: projectEmailSender(),
    // Emails are sent after the answer, kept alive by waitUntil on Vercel (outside Vercel they just run).
    backgroundTasks: waitUntil,
    loadProject: projectLoader(db),
    loadSocialCredentials: socialCredentialsLoader(db, secretBox()),
  })
  return runtime
}
