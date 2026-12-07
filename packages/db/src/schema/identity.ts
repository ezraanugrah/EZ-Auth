/**
 * The `identity` schema: each project's end users and OAuth state (docs/DATABASE.md §3.2, §4).
 *
 * Tenant isolation rules enforced here, not only in code:
 * - every table has `project_id NOT NULL` → `console.project` (cascade);
 * - every unique key and index starts with `project_id`;
 * - every reference to another identity row is a composite foreign key `(project_id, …)`, so a row of
 *   project A can never point at a row of project B.
 *
 * Three references must become null when their target is deleted (an OAuth client's creator, and the
 * session of an access or refresh token). Postgres can null only the referencing column with
 * `ON DELETE SET NULL (column)`, which Drizzle cannot express; those three foreign keys live in a custom
 * migration (`drizzle/0001_identity_set_null_fks.sql`) instead of this file.
 *
 * Property names are Better Auth's field names (core, admin, jwt and oauth-provider plugins);
 * `src/schema.test.ts` checks them against Better Auth's expected schema. `rate_limit` is EZ Auth's own.
 */
import {
  type AnyPgColumn,
  bigint,
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core"
import { authId, createdAt, ts, updatedAt } from "./columns.ts"
import { project } from "./console.ts"

export const identitySchema = pgSchema("identity")

const projectId = () =>
  uuid("project_id")
    .notNull()
    .references(() => project.id, { onDelete: "cascade" })

// ── Better Auth core (+ admin plugin fields) ────────────────────────────────

export const user = identitySchema.table(
  "user",
  {
    id: authId(),
    projectId: projectId(),
    name: text("name").notNull(),
    // Lowercased and trimmed by Better Auth; unique per project, not globally.
    email: text("email").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    role: text("role"),
    banned: boolean("banned").default(false),
    banReason: text("ban_reason"),
    banExpires: ts("ban_expires"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("user_project_email_key").on(t.projectId, t.email),
    // Target of every composite foreign key to a user.
    unique("user_project_id_key").on(t.projectId, t.id),
  ],
)

/** `(project_id, user_id)` → `user (project_id, id)`. */
const userFk = (name: string, projectIdColumn: AnyPgColumn, userIdColumn: AnyPgColumn) =>
  foreignKey({ name, columns: [projectIdColumn, userIdColumn], foreignColumns: [user.projectId, user.id] })

export const session = identitySchema.table(
  "session",
  {
    id: authId(),
    projectId: projectId(),
    userId: text("user_id").notNull(),
    token: text("token").notNull(),
    expiresAt: ts("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    impersonatedBy: text("impersonated_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("session_project_token_key").on(t.projectId, t.token),
    unique("session_project_id_key").on(t.projectId, t.id),
    index("session_project_user_idx").on(t.projectId, t.userId),
    userFk("session_user_fk", t.projectId, t.userId).onDelete("cascade"),
  ],
)

export const account = identitySchema.table(
  "account",
  {
    id: authId(),
    projectId: projectId(),
    userId: text("user_id").notNull(),
    providerId: text("provider_id").notNull(),
    accountId: text("account_id").notNull(),
    // Provider tokens: stored encrypted by Better Auth (`account.encryptOAuthTokens`).
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    // Argon2id hash.
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("account_project_provider_account_key").on(t.projectId, t.providerId, t.accountId),
    index("account_project_user_idx").on(t.projectId, t.userId),
    userFk("account_user_fk", t.projectId, t.userId).onDelete("cascade"),
  ],
)

export const verification = identitySchema.table(
  "verification",
  {
    id: authId(),
    projectId: projectId(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_project_identifier_idx").on(t.projectId, t.identifier)],
)

/**
 * Rate-limit counters of every project. Not a Better Auth table: plugins cannot add `project_id` to Better
 * Auth's own `rateLimit` model, so the tenancy package passes Better Auth a `rateLimit.customStorage` that
 * counts here with one atomic upsert per request. Keys are Better Auth's (client IP and path).
 */
export const rateLimit = identitySchema.table(
  "rate_limit",
  {
    projectId: projectId(),
    key: text("key").notNull(),
    count: integer("count").notNull(),
    // Milliseconds since the epoch.
    lastRequest: bigint("last_request", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ name: "rate_limit_pkey", columns: [t.projectId, t.key] })],
)

// ── jwt plugin: the project's signing keys ──────────────────────────────────

export const jwks = identitySchema.table(
  "jwks",
  {
    id: authId(),
    projectId: projectId(),
    publicKey: text("public_key").notNull(),
    // Encrypted by Better Auth with the project's derived secret.
    privateKey: text("private_key").notNull(),
    alg: text("alg"),
    crv: text("crv"),
    createdAt: createdAt(),
    expiresAt: ts("expires_at"),
  },
  (t) => [index("jwks_project_idx").on(t.projectId)],
)

// ── oauth-provider plugin: applications, resources, tokens, consent ─────────

export const oauthClient = identitySchema.table(
  "oauth_client",
  {
    id: authId(),
    projectId: projectId(),
    clientId: text("client_id").notNull(),
    // Hashed by the plugin (`storeClientSecret`); shown to the developer once.
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: boolean("disabled").default(false),
    skipConsent: boolean("skip_consent"),
    enableEndSession: boolean("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: text("scopes").array(),
    clientCredentialsScopes: text("client_credentials_scopes").array(),
    // Set only for clients an end user registered; the foreign key is in the custom migration.
    userId: text("user_id"),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: text("contacts").array(),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    // Matched exactly (no wildcards).
    redirectUris: text("redirect_uris").array().notNull(),
    postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: text("grant_types").array(),
    responseTypes: text("response_types").array(),
    requirePKCE: boolean("require_pkce"),
    dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").default(false),
    referenceId: text("reference_id"),
    metadata: jsonb("metadata"),
    createdAt: ts("created_at").defaultNow(),
    updatedAt: ts("updated_at").defaultNow(),
  },
  (t) => [
    // Target of the composite foreign keys from tokens, consents and client resources.
    unique("oauth_client_project_client_key").on(t.projectId, t.clientId),
    index("oauth_client_project_user_idx").on(t.projectId, t.userId),
  ],
)

/** `(project_id, client_id)` → `oauth_client (project_id, client_id)`. */
const clientFk = (name: string, projectIdColumn: AnyPgColumn, clientIdColumn: AnyPgColumn) =>
  foreignKey({
    name,
    columns: [projectIdColumn, clientIdColumn],
    foreignColumns: [oauthClient.projectId, oauthClient.clientId],
  })

export const oauthResource = identitySchema.table(
  "oauth_resource",
  {
    id: authId(),
    projectId: projectId(),
    // A resource indicator (RFC 8707), usually a URL; two projects may protect the same API.
    identifier: text("identifier").notNull(),
    name: text("name").notNull(),
    accessTokenTtl: integer("access_token_ttl"),
    refreshTokenTtl: integer("refresh_token_ttl"),
    signingAlgorithm: text("signing_algorithm"),
    signingKeyId: text("signing_key_id"),
    allowedScopes: text("allowed_scopes").array(),
    customClaims: jsonb("custom_claims"),
    dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required").default(false),
    disabled: boolean("disabled").default(false),
    policyVersion: integer("policy_version"),
    metadata: jsonb("metadata"),
    createdAt: ts("created_at").defaultNow(),
    updatedAt: ts("updated_at").defaultNow(),
  },
  (t) => [unique("oauth_resource_project_identifier_key").on(t.projectId, t.identifier)],
)

export const oauthClientResource = identitySchema.table(
  "oauth_client_resource",
  {
    id: authId(),
    projectId: projectId(),
    clientId: text("client_id").notNull(),
    resourceId: text("resource_id").notNull(),
    metadata: jsonb("metadata"),
    createdAt: ts("created_at").defaultNow(),
  },
  (t) => [
    index("oauth_client_resource_project_client_idx").on(t.projectId, t.clientId),
    index("oauth_client_resource_project_resource_idx").on(t.projectId, t.resourceId),
    clientFk("oauth_client_resource_client_fk", t.projectId, t.clientId).onDelete("cascade"),
    foreignKey({
      name: "oauth_client_resource_resource_fk",
      columns: [t.projectId, t.resourceId],
      foreignColumns: [oauthResource.projectId, oauthResource.identifier],
    }).onDelete("cascade"),
  ],
)

export const oauthRefreshToken = identitySchema.table(
  "oauth_refresh_token",
  {
    id: authId(),
    projectId: projectId(),
    // Stored hashed by the plugin.
    token: text("token").notNull(),
    clientId: text("client_id").notNull(),
    // Kept when the hosted session ends (offline access); the foreign key is in the custom migration.
    sessionId: text("session_id"),
    userId: text("user_id").notNull(),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
    revoked: ts("revoked"),
    rotatedAt: ts("rotated_at"),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: ts("rotation_replay_expires_at"),
    authTime: ts("auth_time"),
    confirmation: jsonb("confirmation"),
  },
  (t) => [
    unique("oauth_refresh_token_project_token_key").on(t.projectId, t.token),
    // Target of the access token's composite foreign key.
    unique("oauth_refresh_token_project_id_key").on(t.projectId, t.id),
    index("oauth_refresh_token_project_client_idx").on(t.projectId, t.clientId),
    index("oauth_refresh_token_project_session_idx").on(t.projectId, t.sessionId),
    index("oauth_refresh_token_project_user_idx").on(t.projectId, t.userId),
    index("oauth_refresh_token_project_code_idx").on(t.projectId, t.authorizationCodeId),
    clientFk("oauth_refresh_token_client_fk", t.projectId, t.clientId).onDelete("cascade"),
    userFk("oauth_refresh_token_user_fk", t.projectId, t.userId).onDelete("cascade"),
  ],
)

export const oauthAccessToken = identitySchema.table(
  "oauth_access_token",
  {
    id: authId(),
    projectId: projectId(),
    // Stored hashed by the plugin (opaque access tokens).
    token: text("token").notNull(),
    clientId: text("client_id").notNull(),
    // The foreign key is in the custom migration (see the file comment).
    sessionId: text("session_id"),
    // Null for machine-to-machine tokens.
    userId: text("user_id"),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    refreshId: text("refresh_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
    revoked: ts("revoked"),
    confirmation: jsonb("confirmation"),
  },
  (t) => [
    unique("oauth_access_token_project_token_key").on(t.projectId, t.token),
    index("oauth_access_token_project_client_idx").on(t.projectId, t.clientId),
    index("oauth_access_token_project_session_idx").on(t.projectId, t.sessionId),
    index("oauth_access_token_project_user_idx").on(t.projectId, t.userId),
    index("oauth_access_token_project_code_idx").on(t.projectId, t.authorizationCodeId),
    index("oauth_access_token_project_refresh_idx").on(t.projectId, t.refreshId),
    clientFk("oauth_access_token_client_fk", t.projectId, t.clientId).onDelete("cascade"),
    userFk("oauth_access_token_user_fk", t.projectId, t.userId).onDelete("cascade"),
    foreignKey({
      name: "oauth_access_token_refresh_fk",
      columns: [t.projectId, t.refreshId],
      foreignColumns: [oauthRefreshToken.projectId, oauthRefreshToken.id],
    }).onDelete("cascade"),
  ],
)

export const oauthConsent = identitySchema.table(
  "oauth_consent",
  {
    id: authId(),
    projectId: projectId(),
    clientId: text("client_id").notNull(),
    userId: text("user_id"),
    referenceId: text("reference_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("oauth_consent_project_client_idx").on(t.projectId, t.clientId),
    index("oauth_consent_project_user_idx").on(t.projectId, t.userId),
    clientFk("oauth_consent_client_fk", t.projectId, t.clientId).onDelete("cascade"),
    userFk("oauth_consent_user_fk", t.projectId, t.userId).onDelete("cascade"),
  ],
)

/** Single-use record of a `private_key_jwt` assertion (replay protection). */
export const oauthClientAssertion = identitySchema.table(
  "oauth_client_assertion",
  {
    id: authId(),
    projectId: projectId(),
    expiresAt: ts("expires_at").notNull(),
  },
  (t) => [index("oauth_client_assertion_project_idx").on(t.projectId)],
)
