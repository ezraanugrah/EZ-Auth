import * as consoleTables from "./console.ts"
import * as identityTables from "./identity.ts"
import { accountRelations, sessionRelations, userRelations } from "./identity-relations.ts"

export { consoleTables, identityTables }

/** The console's Better Auth tables, keyed by Better Auth model name (the drizzle adapter's `schema`). */
export const consoleAuthSchema = {
  user: consoleTables.user,
  session: consoleTables.session,
  account: consoleTables.account,
  verification: consoleTables.verification,
  organization: consoleTables.organization,
  member: consoleTables.member,
  invitation: consoleTables.invitation,
  rateLimit: consoleTables.rateLimit,
}

/**
 * Every project's Better Auth tables, keyed by Better Auth model name. Always used through the scoped adapter.
 * `identityTables.rateLimit` is not here: it is EZ Auth's own (see its comment).
 */
export const identityAuthSchema = {
  user: identityTables.user,
  session: identityTables.session,
  account: identityTables.account,
  verification: identityTables.verification,
  jwks: identityTables.jwks,
  oauthClient: identityTables.oauthClient,
  oauthResource: identityTables.oauthResource,
  oauthClientResource: identityTables.oauthClientResource,
  oauthRefreshToken: identityTables.oauthRefreshToken,
  oauthAccessToken: identityTables.oauthAccessToken,
  oauthConsent: identityTables.oauthConsent,
  oauthClientAssertion: identityTables.oauthClientAssertion,
}

/**
 * The tenant runtime's Drizzle schema: the project tables plus the relations Better Auth's joins use
 * (`db.query.<model>` needs them). Pass it to `drizzle({ schema })` for the database given to the runtime.
 */
export const identityQuerySchema = {
  ...identityAuthSchema,
  userRelations,
  sessionRelations,
  accountRelations,
}
