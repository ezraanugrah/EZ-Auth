import { defineConfig, devices } from "@playwright/test"

// Interoperability against a deployment (Roadmap 4.6, e2e/interop.spec.ts): no local servers are started.
// INTEROP_AUTH_URL, DATABASE_URL and EZAUTH_SECRET must all belong to that deployment.
export default defineConfig({
  testDir: "./e2e",
  testMatch: "interop.spec.ts",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: { trace: "off" },
  projects: [{ name: "chrome", use: { ...devices["Desktop Chrome"], channel: "chrome" } }],
})
