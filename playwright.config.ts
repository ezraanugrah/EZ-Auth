import { defineConfig, devices } from "@playwright/test"

// End-to-end tests run in the installed Google Chrome (`channel: "chrome"`): no browser download.
// Locally they reuse running dev servers (console on 3000, hosted auth on 3001); CI starts them.
export default defineConfig({
  testDir: "./e2e",
  // Runs against a deployment, with its own configuration (playwright.interop.config.ts).
  testIgnore: "interop.spec.ts",
  // The dev server compiles each route on its first request, which is slow on the development Mac:
  // tests and the assertions that wait for a freshly compiled page or auth route get extra time.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chrome", use: { ...devices["Desktop Chrome"], channel: "chrome" } }],
  webServer: [
    {
      command: "npm run dev:console",
      url: "http://localhost:3000/api/health",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: "npm run dev:auth",
      url: "http://localhost:3001/api/health",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
