import type { Logger } from "drizzle-orm"
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres"
import pg from "pg"
import { identityQuerySchema } from "./schema/index.ts"

export type Database = NodePgDatabase

/** A database for the tenant runtime: it knows the project tables and their relations (for joins). */
export type IdentityDatabase = NodePgDatabase<typeof identityQuerySchema>

export interface DbOptions {
  /** Pool size per process. Serverless functions keep it small (Neon's pooled endpoint does the rest). */
  max?: number
  /** Shown in `pg_stat_activity`. */
  applicationName?: string
}

/** A Drizzle database over a `pg` pool. Close it with `pool.end()` in scripts and tests. */
export function createDb(connectionString: string, options: DbOptions = {}): { db: Database; pool: pg.Pool } {
  const pool = new pg.Pool({
    connectionString,
    max: options.max ?? 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    application_name: options.applicationName ?? "ezauth",
  })
  return { db: drizzle({ client: pool }), pool }
}

/** The tenant runtime's view of a pool: project tables and relations, optionally logging every statement. */
export function identityDatabase(pool: pg.Pool, options: { logger?: Logger } = {}): IdentityDatabase {
  return drizzle({ client: pool, schema: identityQuerySchema, logger: options.logger })
}
