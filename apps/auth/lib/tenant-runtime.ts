/**
 * The hosted auth app's tenant runtime: one per server process, created on the first project request, so
 * `next build` needs neither secrets nor a database.
 */
import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { parseEnv, secretString, z } from "@ezauth/config"
import { identityDatabase } from "@ezauth/db"
import { createTenantRuntime, type EmailMessage, projectLoader, type TenantRuntime } from "@ezauth/tenancy"
import { attachDatabasePool } from "@vercel/functions"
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

async function sendEmail(message: EmailMessage) {
  if (process.env.NODE_ENV !== "production") {
    console.info(`[email] ${message.kind} for ${message.to} (${message.projectRef}): ${message.url}`)
    return
  }
  // No email provider until a domain exists (Resend). Links are bearer secrets: never logged in production.
  console.warn(`[email] not sent, no provider configured (${message.kind}, project ${message.projectRef})`)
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
    sendEmail,
    loadProject: projectLoader(db),
  })
  return runtime
}
