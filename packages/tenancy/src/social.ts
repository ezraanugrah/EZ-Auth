/**
 * A project's GitHub and Google credentials for its instance (Roadmap 4.4, ADR 018). The console stores
 * the client secret encrypted (ADR 009); the runtime decrypts it here, when it builds the instance, and
 * keeps it only in that instance's options. It never reaches `TenantProject`, which the hosted pages read.
 */
import type { SecretBox } from "@ezauth/crypto"
import { consoleTables, type IdentityDatabase } from "@ezauth/db"
import { and, eq, inArray } from "drizzle-orm"
import type { TenantProject } from "./project-auth.ts"
import { isSocialProvider, providerNames, SOCIAL_PROVIDERS, type SocialProvider } from "./settings.ts"

export interface SocialCredential {
  clientId: string
  /** Plain text: only ever handed to the provider's token endpoint by Better Auth. */
  clientSecret: string
}

export type SocialCredentials = Partial<Record<SocialProvider, SocialCredential>>

const { socialConnection } = consoleTables

/**
 * Loads and decrypts the credentials of the providers a project has turned on. A provider whose
 * credentials are missing or cannot be decrypted (no keys on this app, a key it does not have) is left out,
 * so its button is not shown and the other methods keep working. Warnings name the project and the
 * provider, never a value.
 */
export function socialCredentialsLoader(
  db: IdentityDatabase,
  box: SecretBox | null,
  warn: (message: string) => void = console.warn,
) {
  return async (project: TenantProject): Promise<SocialCredentials> => {
    const wanted = SOCIAL_PROVIDERS.filter((provider) => project.methods[provider])
    if (!wanted.length) return {}
    const off = (provider: SocialProvider, why: string) =>
      warn(`[auth] ${providerNames[provider]} sign-in is off for ${project.ref}: ${why}`)
    if (!box) {
      for (const provider of wanted) off(provider, "EZAUTH_ENCRYPTION_KEYS is not set on this app")
      return {}
    }
    const rows = await db
      .select({
        provider: socialConnection.provider,
        clientId: socialConnection.clientId,
        clientSecretJwe: socialConnection.clientSecretJwe,
      })
      .from(socialConnection)
      .where(and(eq(socialConnection.projectId, project.id), inArray(socialConnection.provider, wanted)))
    const credentials: SocialCredentials = {}
    for (const row of rows) {
      if (!isSocialProvider(row.provider)) continue
      try {
        credentials[row.provider] = {
          clientId: row.clientId,
          clientSecret: await box.decrypt(row.clientSecretJwe),
        }
      } catch {
        off(row.provider, "its stored secret cannot be decrypted with EZAUTH_ENCRYPTION_KEYS")
      }
    }
    for (const provider of wanted)
      if (!rows.some((row) => row.provider === provider)) off(provider, "no credentials are saved")
    return credentials
  }
}
