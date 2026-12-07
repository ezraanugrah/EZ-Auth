/**
 * The `console` schema: developers, teams, projects and everything about them (docs/DATABASE.md §3.1).
 *
 * The first eight tables belong to the console's own Better Auth instance (core tables, the organization
 * plugin and database rate limiting). Their property names are Better Auth's field names; the columns are
 * snake_case. `src/schema.test.ts` checks them against Better Auth's expected schema.
 */
import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core"
import { authId, createdAt, ownId, ts, updatedAt } from "./columns.ts"

export const consoleSchema = pgSchema("console")

// ── Better Auth: developers ─────────────────────────────────────────────────

export const user = consoleSchema.table("user", {
  id: authId(),
  name: text("name").notNull(),
  email: text("email").notNull().unique("user_email_key"),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const session = consoleSchema.table(
  "session",
  {
    id: authId(),
    token: text("token").notNull().unique("session_token_key"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    expiresAt: ts("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    activeOrganizationId: text("active_organization_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("session_user_idx").on(t.userId)],
)

export const account = consoleSchema.table(
  "account",
  {
    id: authId(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    providerId: text("provider_id").notNull(),
    accountId: text("account_id").notNull(),
    // GitHub tokens are not needed after sign-in; the console does not request them to be stored.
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
    unique("account_provider_account_key").on(t.providerId, t.accountId),
    index("account_user_idx").on(t.userId),
  ],
)

export const verification = consoleSchema.table(
  "verification",
  {
    id: authId(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
)

// ── Better Auth organization plugin: teams ──────────────────────────────────

export const organization = consoleSchema.table("organization", {
  id: authId(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique("organization_slug_key"),
  logo: text("logo"),
  metadata: text("metadata"),
  createdAt: createdAt(),
})

export const member = consoleSchema.table(
  "member",
  {
    id: authId(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("member"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("member_organization_user_key").on(t.organizationId, t.userId),
    index("member_user_idx").on(t.userId),
    check("member_role_check", sql`${t.role} in ('owner', 'admin', 'member')`),
  ],
)

export const invitation = consoleSchema.table(
  "invitation",
  {
    id: authId(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role"),
    status: text("status").notNull().default("pending"),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("invitation_organization_idx").on(t.organizationId),
    index("invitation_email_idx").on(t.email),
  ],
)

// ── Better Auth rate limiting (database storage: serverless instances share no memory) ──

export const rateLimit = consoleSchema.table("rate_limit", {
  id: authId(),
  key: text("key").notNull().unique("rate_limit_key_key"),
  count: integer("count").notNull(),
  // Milliseconds since the epoch.
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
})

// ── EZ Auth: projects ───────────────────────────────────────────────────────

export const project = consoleSchema.table(
  "project",
  {
    id: ownId(),
    // Public, immutable reference used in URLs and issuers: `p_` + random characters.
    ref: text("ref").notNull().unique("project_ref_key"),
    // A team with projects cannot be deleted: its projects are deleted first.
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    environment: text("environment").notNull().default("development"),
    // Bumped on every settings change; the tenant runtime caches auth instances by it.
    configVersion: integer("config_version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    // Soft delete: restorable for 7 days, then removed with everything in `identity` (cascade).
    deletedAt: ts("deleted_at"),
  },
  (t) => [
    unique("project_organization_slug_key").on(t.organizationId, t.slug),
    check("project_environment_check", sql`${t.environment} in ('development', 'production')`),
    check("project_ref_check", sql`${t.ref} ~ '^p_[a-z0-9]{8,32}$'`),
  ],
)

export const projectSettings = consoleSchema.table(
  "project_settings",
  {
    projectId: uuid("project_id")
      .primaryKey()
      .references(() => project.id, { onDelete: "cascade" }),
    // Enabled sign-in methods, e.g. { "password": true, "magicLink": false, "github": true, "google": false }.
    methods: jsonb("methods").notNull().default({ password: true }),
    // Lifetimes in seconds; the console enforces safe limits.
    sessionTtl: integer("session_ttl").notNull().default(604_800),
    refreshTtl: integer("refresh_ttl").notNull().default(2_592_000),
    // { "logoUrl": "...", "color": "#2563eb", "theme": "auto" }: no HTML, CSS or scripts.
    brand: jsonb("brand").notNull().default({}),
    allowedOrigins: text("allowed_origins").array().notNull().default(sql`'{}'::text[]`),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("project_settings_session_ttl_check", sql`${t.sessionTtl} between 300 and 7776000`),
    check("project_settings_refresh_ttl_check", sql`${t.refreshTtl} between 3600 and 31536000`),
  ],
)

export const socialConnection = consoleSchema.table(
  "social_connection",
  {
    id: ownId(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    clientId: text("client_id").notNull(),
    // The OAuth app's client secret as a JWE (dir + A256GCM); never stored or logged in plain text.
    clientSecretJwe: text("client_secret_jwe").notNull(),
    // `kid` of the encryption key, to find rows to re-encrypt when the key rotates.
    keyId: text("key_id").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("social_connection_project_provider_key").on(t.projectId, t.provider),
    check("social_connection_provider_check", sql`${t.provider} in ('github', 'google')`),
  ],
)

export const apiKey = consoleSchema.table(
  "api_key",
  {
    id: ownId(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // `ez_sk_` + 8 characters, shown in the console to recognise the key.
    prefix: text("prefix").notNull(),
    // SHA-256 of the full key (base64url). The key itself is shown once and never stored.
    hash: text("hash").notNull().unique("api_key_hash_key"),
    lastFour: text("last_four").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    lastUsedAt: ts("last_used_at"),
    revokedAt: ts("revoked_at"),
  },
  (t) => [index("api_key_project_idx").on(t.projectId)],
)

export const auditEvent = consoleSchema.table(
  "audit_event",
  {
    id: ownId(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // Kept (as null) when the project is removed, so the team's log still shows what happened.
    projectId: uuid("project_id").references(() => project.id, { onDelete: "set null" }),
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    target: text("target"),
    // Keyed hash of the IP address, never the address itself.
    ipHash: text("ip_hash"),
    // Context without secrets or tokens.
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_event_organization_created_idx").on(t.organizationId, t.createdAt.desc()),
    index("audit_event_project_created_idx").on(t.projectId, t.createdAt.desc()),
    check(
      "audit_event_actor_type_check",
      sql`${t.actorType} in ('developer', 'end_user', 'api_key', 'system')`,
    ),
  ],
)
