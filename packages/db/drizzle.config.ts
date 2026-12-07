import { defineConfig } from "drizzle-kit"

// `npm run db:generate` turns schema changes into a new SQL migration in ./drizzle, to be reviewed and
// committed. Production applies migrations with `npm run db:migrate`, never `drizzle-kit push`.
export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/schema/console.ts", "./src/schema/identity.ts"],
  out: "./drizzle",
  schemaFilter: ["console", "identity"],
  migrations: { schema: "drizzle", table: "__drizzle_migrations" },
  strict: true,
  verbose: true,
})
