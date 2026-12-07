/**
 * Static checks of the Drizzle schema (no database needed):
 * 1. It holds exactly what Better Auth 1.7 writes, using the same check Better Auth runs at start-up.
 * 2. The `identity` schema follows the tenant-isolation rules of docs/DATABASE.md §4.
 */

import { SchemaMismatchError, schemaCheckFor } from "@better-auth/core/db/internal"
import { oauthProvider } from "@better-auth/oauth-provider"
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { admin, jwt, organization } from "better-auth/plugins"
import { is } from "drizzle-orm"
import { drizzle } from "drizzle-orm/node-postgres"
import { getTableConfig, PgTable } from "drizzle-orm/pg-core"
import { describe, expect, it } from "vitest"
import { consoleAuthSchema, consoleTables, identityAuthSchema, identityTables } from "./schema/index.ts"

/** Declares `projectId` on every identity model, as the tenancy plugin (Phase 1.4) does. */
const projectIdOnEveryModel = {
  id: "test-project-id",
  schema: Object.fromEntries(
    Object.keys(identityAuthSchema).map((model) => [
      model,
      { fields: { projectId: { type: "string", required: false, input: false } } },
    ]),
  ),
} as BetterAuthPlugin

const consoleOptions: BetterAuthOptions = {
  plugins: [organization()],
  rateLimit: { enabled: true, storage: "database" },
}

const identityOptions: BetterAuthOptions = {
  plugins: [
    jwt(),
    admin(),
    oauthProvider({ loginPage: "/sign-in", consentPage: "/consent" }),
    projectIdOnEveryModel,
  ],
  // Projects count rate limits in `identity.rate_limit` through a custom storage (Phase 1.4).
  rateLimit: { enabled: true, customStorage: { consume: async () => ({ allowed: true, retryAfter: null }) } },
}

/** Runs the schema check Better Auth's drizzle adapter registers; resolves when nothing is missing. */
async function checkAgainstBetterAuth(schema: Record<string, unknown>, options: BetterAuthOptions) {
  const adapter = drizzleAdapter(drizzle.mock(), { provider: "pg", schema })(options)
  const check = schemaCheckFor(adapter)
  if (!check) throw new Error("Better Auth registered no schema check for the drizzle adapter")
  await check()
}

describe("Better Auth conformance", () => {
  it("console tables hold what the console's Better Auth instance writes", async () => {
    await expect(checkAgainstBetterAuth(consoleAuthSchema, consoleOptions)).resolves.toBeUndefined()
  })

  it("identity tables hold what a project's Better Auth instance writes", async () => {
    await expect(checkAgainstBetterAuth(identityAuthSchema, identityOptions)).resolves.toBeUndefined()
  })

  it("the check catches a missing table and a column Better Auth would not fill", async () => {
    const { jwks: _missing, ...withoutJwks } = identityAuthSchema
    const error = await checkAgainstBetterAuth(withoutJwks, identityOptions).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SchemaMismatchError)
    expect((error as SchemaMismatchError).findings).toContainEqual({ kind: "missing-table", table: "jwks" })

    // Without the tenancy plugin, Better Auth does not write `project_id`, and it has no default.
    const withoutProject = { ...identityOptions, plugins: identityOptions.plugins?.slice(0, -1) }
    const required = await checkAgainstBetterAuth(identityAuthSchema, withoutProject).catch((e: unknown) => e)
    expect(required).toBeInstanceOf(SchemaMismatchError)
    expect((required as SchemaMismatchError).findings).toContainEqual({
      kind: "unexpected-required-column",
      table: "user",
      column: "projectId",
    })
  })
})

/** The tables a schema module exports (skipping the `pgSchema` object). */
const tablesOf = (module: Record<string, unknown>) =>
  Object.values(module).filter((value): value is PgTable => is(value, PgTable))

const identity = tablesOf(identityTables).map((table) => getTableConfig(table))

describe("identity schema isolation rules", () => {
  it("maps every identity table to Better Auth except EZ Auth's own rate_limit", () => {
    const mapped = Object.values(identityAuthSchema).map((table) => getTableConfig(table).name)
    expect(identity.map((t) => t.name).sort()).toEqual([...mapped, "rate_limit"].sort())
  })

  it.each(identity.map((t) => [t.name, t] as const))(
    "%s has project_id NOT NULL → console.project, cascade",
    (_, t) => {
      const column = t.columns.find((c) => c.name === "project_id")
      expect(column?.notNull).toBe(true)
      const projectFks = t.foreignKeys.filter((fk) => {
        const { columns, foreignTable } = fk.reference()
        const target = getTableConfig(foreignTable)
        return columns.length === 1 && target.schema === "console" && target.name === "project"
      })
      expect(projectFks.map((fk) => [fk.reference().columns[0]?.name, fk.onDelete])).toEqual([
        ["project_id", "cascade"],
      ])
    },
  )

  it.each(identity.map((t) => [t.name, t] as const))(
    "%s: every unique key and index starts with project_id",
    (_, t) => {
      for (const u of t.uniqueConstraints) expect(u.columns[0]?.name, u.name).toBe("project_id")
      for (const pk of t.primaryKeys) expect(pk.columns[0]?.name, pk.getName()).toBe("project_id")
      for (const i of t.indexes) {
        const first = i.config.columns[0] as { name?: string } | undefined
        expect(first?.name, i.config.name).toBe("project_id")
      }
      // No single-column unique flags (`.unique()`) on identity columns: they would be global.
      for (const c of t.columns) expect(c.isUnique, c.name).toBe(false)
    },
  )

  it.each(identity.map((t) => [t.name, t] as const))(
    "%s: references to identity rows are composite",
    (_, t) => {
      for (const fk of t.foreignKeys) {
        const ref = fk.reference()
        if (getTableConfig(ref.foreignTable).schema !== "identity") continue
        expect(ref.columns.map((c) => c.name)[0]).toBe("project_id")
        expect(ref.foreignColumns.map((c) => c.name)[0]).toBe("project_id")
        expect(ref.columns.length).toBe(2)
      }
    },
  )
})

describe("console schema", () => {
  it("defines the tables in docs/DATABASE.md §3.1", () => {
    const names = tablesOf(consoleTables)
      .map((table) => getTableConfig(table).name)
      .sort()
    expect(names).toEqual(
      [
        "account",
        "api_key",
        "audit_event",
        "invitation",
        "member",
        "organization",
        "project",
        "project_settings",
        "rate_limit",
        "session",
        "social_connection",
        "user",
        "verification",
      ].sort(),
    )
  })
})
