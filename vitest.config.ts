import { existsSync } from "node:fs"
import { defineConfig } from "vitest/config"

// Locally, TEST_DATABASE_URL comes from the git-ignored .env; CI sets it in the workflow.
if (existsSync(".env")) process.loadEnvFile(".env")

export default defineConfig({
  test: {
    include: ["packages/*/src/**/*.test.{ts,tsx}", "apps/*/{src,lib}/**/*.test.{ts,tsx}"],
    environment: "node",
    // Database tests share one test database; run files one at a time.
    fileParallelism: false,
  },
})
