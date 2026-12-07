/**
 * Console sign-in in a real browser (Roadmap 2.1): sign up, verify the email, sign out, sign in, reset the
 * password. Emails come from the development mailbox the console writes (`.ezauth-dev/mail.jsonl`), and the
 * pages pass axe's WCAG 2.2 A/AA rules in light and dark mode.
 */
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import AxeBuilder from "@axe-core/playwright"
import { expect, type Page, test } from "@playwright/test"
import pg from "pg"

const MAILBOX = resolve(import.meta.dirname, "../.ezauth-dev/mail.jsonl")
const DOMAIN = "e2e.example.com"
const wcag = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

if (existsSync(resolve(import.meta.dirname, "../.env")) && !process.env.DATABASE_URL) {
  process.loadEnvFile(resolve(import.meta.dirname, "../.env"))
}

/** The newest link of `kind` sent to `to`, waiting for the console to write it. */
async function linkFor(to: string, kind: "verify-email" | "reset-password") {
  let url: string | undefined
  await expect
    .poll(() => {
      if (!existsSync(MAILBOX)) return undefined
      const lines = readFileSync(MAILBOX, "utf8").trim().split("\n")
      url = lines
        .map((line) => JSON.parse(line) as { kind: string; to: string; url: string })
        .findLast((m) => m.to === to && m.kind === kind)?.url
      return url
    })
    .toBeTruthy()
  return url as string
}

async function violations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(wcag).analyze()
  return violations.map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }))
}

// Tests run in parallel workers, and each worker runs afterAll when it finishes: a worker deletes only the
// developers it created, never those of a test still running in another worker.
const created: string[] = []

test.afterAll(async () => {
  if (!process.env.DATABASE_URL || created.length === 0) return
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 })
  await pool.query(`delete from console.user where email = any($1)`, [created])
  await pool.end()
})

test("sign up, verify, sign out, sign in and reset the password", async ({ page }) => {
  const email = `dev-${Date.now()}@${DOMAIN}`
  created.push(email)
  const password = "first passphrase 1"

  await page.goto("/")
  await page.getByRole("link", { name: "Create an account" }).click()
  await expect(page.getByRole("heading", { name: "Create your EZ Auth account" })).toBeVisible()
  await page.getByLabel("Name").fill("E2E Developer")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Create account" }).click()
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible()

  // Before verifying, sign-in is refused with an offer to resend.
  await page.goto("/sign-in")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Continue" }).click()
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Verify your email first")
  await expect(page.getByRole("button", { name: "Send a new link" })).toBeVisible()

  await page.goto(await linkFor(email, "verify-email"))
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByTestId("signed-in-as")).toHaveText(email)
  expect(await page.evaluate(() => document.cookie)).toBe("") // the session cookie is HttpOnly

  await page.getByRole("button", { name: "Sign out" }).click()
  await expect(page).toHaveURL(/\/sign-in$/)
  await page.goto("/dashboard")
  await expect(page).toHaveURL(/\/sign-in$/)

  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill("not the password")
  await page.getByRole("button", { name: "Continue" }).click()
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Wrong email or password.")

  await page.getByRole("link", { name: "Forgot password?" }).click()
  // Client-side navigation: wait for the new page before filling its field.
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible()
  await page.getByLabel("Email").fill(email)
  await page.getByRole("button", { name: "Send reset link" }).click()
  await expect(page.getByText("If an account uses that email")).toBeVisible()

  const newPassword = "second passphrase 2"
  await page.goto(await linkFor(email, "reset-password"))
  await expect(page).toHaveURL(/\/reset-password\?token=/)
  await page.getByLabel("New password", { exact: true }).fill(newPassword)
  await page.getByRole("button", { name: "Save password" }).click()
  await expect(page.getByRole("heading", { name: "Password changed" })).toBeVisible()

  await page.getByRole("link", { name: "Sign in" }).click()
  await expect(page.getByRole("heading", { name: "Sign in to EZ Auth" })).toBeVisible()
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill(newPassword)
  await page.getByRole("button", { name: "Continue" }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
})

test("an invalid reset link explains what to do", async ({ page }) => {
  await page.goto("/reset-password?error=INVALID_TOKEN")
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This link is invalid or has expired")
  await expect(page.getByRole("link", { name: "Get a new link" })).toBeVisible()
})

for (const colorScheme of ["light", "dark"] as const) {
  test(`auth pages have no WCAG violations (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    for (const path of ["/", "/sign-in", "/sign-up", "/forgot-password", "/verify-email"]) {
      await page.goto(path)
      await page.waitForLoadState("networkidle")
      expect({ path, violations: await violations(page) }).toEqual({ path, violations: [] })
    }
  })
}
