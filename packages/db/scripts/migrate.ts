// Applies migrations to DATABASE_URL: `npm run db:migrate` (reads the repository's .env when present).
import { parseEnv, z } from "@ezauth/config"
import { runMigrations } from "../src/migrate.ts"

const env = parseEnv({ DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }) })
await runMigrations(env.DATABASE_URL)
console.info("Migrations applied.")
