export { createDb, type Database, type DbOptions, type IdentityDatabase, identityDatabase } from "./client.ts"
export { migrationsFolder, runMigrations } from "./migrate.ts"
export {
  consoleAuthSchema,
  consoleTables,
  identityAuthSchema,
  identityQuerySchema,
  identityTables,
} from "./schema/index.ts"
