/**
 * Saving a project's sign-in methods, social credentials and branding (Roadmap 3.2, ADR 016).
 *
 * Every change runs in one transaction that locks the project's settings row, so concurrent saves cannot
 * leave a provider on without credentials. It bumps `project.config_version` (the tenant runtime then
 * builds a fresh instance) and writes an audit event without secrets. Social client secrets are encrypted
 * as JWE (ADR 009) and never read back by the console.
 */
import type { SecretBox } from "@ezauth/crypto"
import { consoleTables, type IdentityDatabase } from "@ezauth/db"
import {
  type Brand,
  colorProblem,
  logoUrlProblem,
  METHODS,
  type Methods,
  normalizeColor,
  parseBrand,
  parseMethods,
  providerNames,
  type SocialProvider,
  THEMES,
  type Theme,
} from "@ezauth/tenancy/settings"
import { and, eq, sql } from "drizzle-orm"
import { type Developer, InputError, type ProjectSummary } from "./projects.ts"

const { project, projectSettings, socialConnection, auditEvent } = consoleTables

type Transaction = Parameters<Parameters<IdentityDatabase["transaction"]>[0]>[0]

export interface SocialConnectionSummary {
  clientId: string
  updatedAt: Date
}

export interface ProjectSettings {
  methods: Methods
  brand: Brand
  /** Saved credentials by provider. The client secret is never part of it. */
  social: Partial<Record<SocialProvider, SocialConnectionSummary>>
  /** Changes with every save: forms remount with the saved values. */
  configVersion: number
}

const MAX_CLIENT_ID = 256
const MAX_CLIENT_SECRET = 512
// Printable ASCII without spaces: what GitHub and Google issue.
const CREDENTIAL = /^[\x21-\x7e]+$/

/** The callback URL to register in the provider's OAuth app: Better Auth's `/callback/<provider>`. */
export function socialCallbackUrl(authUrl: string, ref: string, provider: SocialProvider): string {
  return `${new URL(authUrl).origin}/p/${ref}/callback/${provider}`
}

export async function getProjectSettings(db: IdentityDatabase, projectId: string): Promise<ProjectSettings> {
  const [row] = await db
    .select({
      methods: projectSettings.methods,
      brand: projectSettings.brand,
      configVersion: project.configVersion,
    })
    .from(projectSettings)
    .innerJoin(project, eq(project.id, projectSettings.projectId))
    .where(eq(projectSettings.projectId, projectId))
    .limit(1)
  if (!row) throw new Error("The project has no settings")
  // Never select client_secret_jwe: the console has no use for it.
  const connections = await db
    .select({
      provider: socialConnection.provider,
      clientId: socialConnection.clientId,
      updatedAt: socialConnection.updatedAt,
    })
    .from(socialConnection)
    .where(eq(socialConnection.projectId, projectId))
  return {
    methods: parseMethods(row.methods),
    brand: parseBrand(row.brand),
    social: Object.fromEntries(
      connections.map((c) => [c.provider, { clientId: c.clientId, updatedAt: c.updatedAt }]),
    ),
    configVersion: row.configVersion,
  }
}

/** Locks the project's settings row for the rest of the transaction and returns its methods. */
async function lockSettings(tx: Transaction, projectId: string): Promise<Methods> {
  const [row] = await tx
    .select({ methods: projectSettings.methods })
    .from(projectSettings)
    .where(eq(projectSettings.projectId, projectId))
    .for("update")
  if (!row) throw new Error("The project has no settings")
  return parseMethods(row.methods)
}

/** Bumps the config version and records what changed (never a secret). */
async function recordChange(
  tx: Transaction,
  developer: Developer,
  target: ProjectSummary,
  action: string,
  metadata: Record<string, unknown>,
) {
  await tx
    .update(project)
    .set({ configVersion: sql`${project.configVersion} + 1`, updatedAt: new Date() })
    .where(eq(project.id, target.id))
  await tx.insert(auditEvent).values({
    organizationId: target.organizationId,
    projectId: target.id,
    actorType: "developer",
    actorId: developer.id,
    action,
    target: target.ref,
    metadata,
  })
}

async function connectedProviders(tx: Transaction, projectId: string): Promise<Set<string>> {
  const rows = await tx
    .select({ provider: socialConnection.provider })
    .from(socialConnection)
    .where(eq(socialConnection.projectId, projectId))
  return new Set(rows.map((row) => row.provider))
}

/** Turns methods on and off. `input` holds the form's checkboxes: "on" turns a method on. */
export async function saveMethods(
  db: IdentityDatabase,
  developer: Developer,
  target: ProjectSummary,
  input: Partial<Record<string, unknown>>,
): Promise<Methods> {
  const methods = Object.fromEntries(METHODS.map((m) => [m, input[m] === "on"])) as Methods
  if (!METHODS.some((m) => methods[m])) throw new InputError("Keep at least one sign-in method on.")
  return db.transaction(async (tx) => {
    await lockSettings(tx, target.id)
    const connected = await connectedProviders(tx, target.id)
    for (const provider of ["github", "google"] as const) {
      if (methods[provider] && !connected.has(provider)) {
        throw new InputError(`Save your ${providerNames[provider]} credentials before turning it on.`)
      }
    }
    await tx
      .update(projectSettings)
      .set({ methods, updatedAt: new Date() })
      .where(eq(projectSettings.projectId, target.id))
    await recordChange(tx, developer, target, "project.sign_in_methods_updated", { methods })
    return methods
  })
}

function validateClientId(raw: unknown, provider: SocialProvider): string {
  const value = typeof raw === "string" ? raw.trim() : ""
  if (!value) throw new InputError(`Enter the ${providerNames[provider]} client ID.`)
  if (value.length > MAX_CLIENT_ID || !CREDENTIAL.test(value)) {
    throw new InputError(`That does not look like a ${providerNames[provider]} client ID.`)
  }
  return value
}

/** The new client secret, or null when the field was left empty (keep the stored one). */
function validateClientSecret(raw: unknown, provider: SocialProvider): string | null {
  const value = typeof raw === "string" ? raw.trim() : ""
  if (!value) return null
  if (value.length > MAX_CLIENT_SECRET || !CREDENTIAL.test(value)) {
    throw new InputError(`That does not look like a ${providerNames[provider]} client secret.`)
  }
  return value
}

/**
 * Saves a provider's OAuth app credentials. The client secret is encrypted before it is stored; without a
 * new secret the stored one is kept. Nothing secret is returned.
 */
export async function saveSocialConnection(
  deps: { db: IdentityDatabase; box: SecretBox | null },
  developer: Developer,
  target: ProjectSummary,
  provider: SocialProvider,
  input: { clientId: unknown; clientSecret: unknown },
): Promise<void> {
  if (!deps.box) throw new Error("Stored-secret encryption is not configured (EZAUTH_ENCRYPTION_KEYS)")
  const box = deps.box
  const clientId = validateClientId(input.clientId, provider)
  const clientSecret = validateClientSecret(input.clientSecret, provider)
  const encrypted = clientSecret === null ? null : await box.encrypt(clientSecret)
  await deps.db.transaction(async (tx) => {
    await lockSettings(tx, target.id)
    const now = new Date()
    if (encrypted === null) {
      const updated = await tx
        .update(socialConnection)
        .set({ clientId, updatedAt: now })
        .where(and(eq(socialConnection.projectId, target.id), eq(socialConnection.provider, provider)))
        .returning({ id: socialConnection.id })
      if (updated.length === 0) throw new InputError(`Enter the ${providerNames[provider]} client secret.`)
    } else {
      await tx
        .insert(socialConnection)
        .values({ projectId: target.id, provider, clientId, clientSecretJwe: encrypted, keyId: box.keyId })
        .onConflictDoUpdate({
          target: [socialConnection.projectId, socialConnection.provider],
          set: { clientId, clientSecretJwe: encrypted, keyId: box.keyId, updatedAt: now },
        })
    }
    await recordChange(tx, developer, target, "project.social_connection_saved", {
      provider,
      clientId,
      secretChanged: encrypted !== null,
    })
  })
}

/** Removes a provider's credentials and turns the provider off; refused if no method would stay on. */
export async function removeSocialConnection(
  db: IdentityDatabase,
  developer: Developer,
  target: ProjectSummary,
  provider: SocialProvider,
): Promise<void> {
  await db.transaction(async (tx) => {
    const methods = await lockSettings(tx, target.id)
    const next = { ...methods, [provider]: false }
    if (!METHODS.some((m) => next[m])) {
      throw new InputError(
        `${providerNames[provider]} is the only sign-in method that is on. Turn on another one first.`,
      )
    }
    const removed = await tx
      .delete(socialConnection)
      .where(and(eq(socialConnection.projectId, target.id), eq(socialConnection.provider, provider)))
      .returning({ id: socialConnection.id })
    if (removed.length === 0) return
    await tx
      .update(projectSettings)
      .set({ methods: next, updatedAt: new Date() })
      .where(eq(projectSettings.projectId, target.id))
    await recordChange(tx, developer, target, "project.social_connection_removed", { provider })
  })
}

/** Checks what the branding form sent: empty logo and color mean "use the EZ Auth defaults". */
export function validateBrand(input: { logoUrl: unknown; color: unknown; theme: unknown }): Brand {
  const logo = typeof input.logoUrl === "string" ? input.logoUrl.trim() : ""
  const logoProblem = logo ? logoUrlProblem(logo) : null
  if (logoProblem) throw new InputError(logoProblem)
  const color = typeof input.color === "string" ? normalizeColor(input.color) : ""
  const problem = color ? colorProblem(color) : null
  if (problem) throw new InputError(problem)
  const theme = THEMES.find((theme) => theme === input.theme)
  if (!theme) throw new InputError("Choose auto, light or dark.")
  return { logoUrl: logo || null, color: color || null, theme: theme as Theme }
}

export async function saveBranding(
  db: IdentityDatabase,
  developer: Developer,
  target: ProjectSummary,
  input: { logoUrl: unknown; color: unknown; theme: unknown },
): Promise<Brand> {
  const brand = validateBrand(input)
  return db.transaction(async (tx) => {
    await lockSettings(tx, target.id)
    await tx
      .update(projectSettings)
      .set({ brand, updatedAt: new Date() })
      .where(eq(projectSettings.projectId, target.id))
    await recordChange(tx, developer, target, "project.branding_updated", { ...brand })
    return brand
  })
}
