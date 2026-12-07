import { defineConfig, devices } from "@playwright/test"

// End-to-end tests run in the installed Google Chrome (`channel: "chrome"`): no browser download.
// Locally they reuse a running console dev server; CI starts one.
export default defineConfig({
  testDir: "./e2e",
  // The dev server compiles each route on its first request, which is slow on the development Mac.
  timeout: 60_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chrome", use: { ...devices["Desktop Chrome"], channel: "chrome" } }],
  webServer: {
    command: "npm run dev:console",
    url: "http://localhost:3000/api/health",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
