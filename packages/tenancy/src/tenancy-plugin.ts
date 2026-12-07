import { identityAuthSchema } from "@ezauth/db"
import type { BetterAuthPlugin } from "better-auth"
import { PROJECT_FIELD } from "./scoped-adapter.ts"

/** Better Auth models stored in the `identity` schema; each one carries `projectId`. */
export const IDENTITY_MODELS = Object.keys(identityAuthSchema) as Array<keyof typeof identityAuthSchema>

/**
 * Declares `projectId` on every identity model, so Better Auth and its plugins know the column the scoped
 * adapter writes and filters on. It is never accepted from requests (`input: false`) and never returned.
 *
 * It is `required: false` for Better Auth only: Better Auth's input parser demands required fields before the
 * adapter runs, and the value is not Better Auth's to supply. The database requires it (`NOT NULL`, composite
 * keys) and the scoped adapter sets it on every write.
 */
export function tenancyPlugin() {
  return {
    id: "ezauth-tenancy",
    schema: Object.fromEntries(
      IDENTITY_MODELS.map((model) => [
        model,
        { fields: { [PROJECT_FIELD]: { type: "string", required: false, input: false, returned: false } } },
      ]),
    ),
  } satisfies BetterAuthPlugin
}
