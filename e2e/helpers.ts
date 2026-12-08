/** Shared by the console end-to-end tests: the development mailbox, axe, and developers made for a test. */
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import AxeBuilder from "@axe-core/playwright"
import { expect, type Page, test } from "@playwright/test"
import pg from "pg"

const MAILBOX = resolve(import.meta.dirname, "../.ezauth-dev/mail.jsonl")
export const DOMAIN = "e2e.example.com"
const wcag = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

if (existsSync(resolve(import.meta.dirname, "../.env")) && !process.env.DATABASE_URL) {
  process.loadEnvFile(resolve(import.meta.dirname, "../.env"))
}

/** The newest link of `kind` sent to `to`, waiting for the console to write it. */
export async function linkFor(to: string, kind: "verify-email" | "reset-password" | "magic-link") {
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

/** axe's WCAG 2.2 A/AA violations on the page (or inside `include`). */
export async function violations(page: Page, include?: string) {
  const builder = new AxeBuilder({ page }).withTags(wcag)
  if (include) builder.include(include)
  const { violations } = await builder.analyze()
  return violations.map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }))
}

/**
 * Developers created by the tests of this worker. Tests run in parallel workers and each worker runs
 * afterAll when it finishes, so a worker deletes only its own developers.
 */
const created: string[] = []

export function newDeveloperEmail(prefix = "dev") {
  const email = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@${DOMAIN}`
  created.push(email)
  return email
}

export function deleteCreatedDevelopers() {
  test.afterAll(async () => {
    if (!process.env.DATABASE_URL || created.length === 0) return
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 })
    // Their personal teams and projects first (a team with projects cannot be deleted; deleting a project
    // deletes its applications and identity rows), then the developers.
    const { rows } = await pool.query<{ id: string }>(
      `select m.organization_id as id from console.member m join console.user u on u.id = m.user_id
       where u.email = any($1)`,
      [created],
    )
    const teams = rows.map((row) => row.id)
    await pool.query(`delete from console.project where organization_id = any($1)`, [teams])
    await pool.query(`delete from console.organization where id = any($1)`, [teams])
    await pool.query(`delete from console.user where email = any($1)`, [created])
    await pool.end()
  })
}

/** Signs up a new developer through the API, opens the verification link and lands on the overview. */
export async function signInNewDeveloper(page: Page, name = "Shell Tester") {
  const email = newDeveloperEmail("shell")
  const response = await page.request.post("/api/auth/sign-up/email", {
    // The console checks the Origin of every POST; this is the origin of playwright.config.ts's baseURL.
    headers: { origin: "http://localhost:3000" },
    data: { email, password: "shell passphrase 1", name, callbackURL: "/verify-email" },
  })
  expect(response.status()).toBe(200)
  await page.goto(await linkFor(email, "verify-email"))
  await expect(page).toHaveURL(/\/dashboard$/)
  return email
}

/** Creates a project through the console's form and returns its ref (the page is on its setup page). */
export async function createProject(page: Page, name: string, environment: "Development" | "Production") {
  await page.goto("/projects")
  await page.getByRole("link", { name: "New project" }).first().click()
  await expect(page.getByRole("heading", { level: 1, name: "New project" })).toBeVisible()
  await page.getByLabel("Project name").fill(name)
  await page.getByRole("radio", { name: new RegExp(`^${environment}`) }).check()
  expect(await violations(page)).toEqual([])
  await page.getByRole("button", { name: "Create project" }).click()
  // The new project's page compiles on its first visit, which is slow on a cold dev server.
  await expect(page).toHaveURL(/\/projects\/p_[a-f0-9]{16}$/, { timeout: 30_000 })
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible()
  return page.url().split("/").pop() as string
}
