/**
 * Projects and applications (Roadmap 3.1, 3.3, 3.5): a developer creates a project, registers a web
 * application, sees its client secret once, and finds the issuer, client ID and configuration on the
 * project's setup page. Another developer cannot open the project. axe finds no WCAG 2.2 A/AA violation.
 *
 * Needs AUTH_URL in the console's environment (the hosted auth app's URL), as on a configured deployment.
 */
import { expect, type Page, test } from "@playwright/test"
import { deleteCreatedDevelopers, signInNewDeveloper, violations } from "./helpers"

deleteCreatedDevelopers()

const CALLBACK = "http://localhost:3000/api/auth/callback/ezauth"

async function createProject(page: Page, name: string, environment: "Development" | "Production") {
  await page.goto("/projects")
  await page.getByRole("link", { name: "New project" }).first().click()
  await expect(page.getByRole("heading", { level: 1, name: "New project" })).toBeVisible()
  await page.getByLabel("Project name").fill(name)
  await page.getByRole("radio", { name: new RegExp(`^${environment}`) }).check()
  expect(await violations(page)).toEqual([])
  await page.getByRole("button", { name: "Create project" }).click()
  await expect(page).toHaveURL(/\/projects\/p_[a-f0-9]{16}$/)
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible()
  return page.url().split("/").pop() as string
}

test("a developer creates a project, registers an app and sees its secret only once", async ({
  page,
  browser,
}) => {
  await signInNewDeveloper(page, "Project Owner")
  // The overview's first step opens the new-project form.
  await page.getByRole("link", { name: "Create a project" }).click()
  await expect(page).toHaveURL(/\/projects\/new$/)
  await page.goto("/projects")
  await expect(page.getByText("No projects yet", { exact: true })).toBeVisible()

  const ref = await createProject(page, "My Next App", "Development")
  const main = page.getByRole("main")
  await expect(main).toContainText(`/p/${ref}`)
  await expect(main).toContainText(`/p/${ref}/.well-known/openid-configuration`)
  await expect(page.getByText("No applications yet", { exact: true })).toBeVisible()
  expect(await violations(page)).toEqual([])

  await page.getByRole("link", { name: "New application" }).click()
  await page.getByLabel("Application name").fill("My Next App (web)")
  await page.getByLabel("Redirect URIs").fill("http://192.168.1.20:3000/callback")
  await page.getByRole("button", { name: "Create application" }).click()
  await expect(page.getByRole("main").getByRole("alert")).toContainText("must use https")
  await expect(page.getByLabel("Application name")).toHaveValue("My Next App (web)")

  await page.getByLabel("Redirect URIs").fill(CALLBACK)
  await page.getByRole("button", { name: "Create application" }).click()
  await expect(page.getByText("My Next App (web) is registered")).toBeVisible()
  const secret =
    (await page.getByText("Client secret", { exact: true }).locator("..").locator("code").textContent()) ?? ""
  const clientId =
    (await page.getByText("Client ID", { exact: true }).locator("..").locator("code").textContent()) ?? ""
  expect(secret.length).toBeGreaterThanOrEqual(32)
  expect(clientId.length).toBeGreaterThan(0)
  await expect(main).toContainText(`EZAUTH_CLIENT_SECRET=${secret}`)
  expect(await violations(page)).toEqual([])

  await page.getByRole("link", { name: "I've saved it, back to the project" }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${ref}$`))
  await expect(main).toContainText("My Next App (web)")
  await expect(main).toContainText(clientId)
  await expect(main).toContainText(CALLBACK)
  await expect(main).toContainText(`EZAUTH_CLIENT_ID=${clientId}`)
  // The secret is never shown again: not on the setup page, not after a reload.
  await page.reload()
  expect(await page.content()).not.toContain(secret)
  expect(await violations(page)).toEqual([])

  await page.goto("/projects")
  await expect(page.getByRole("link", { name: "My Next App" })).toBeVisible()

  // Someone else signed in cannot open the project.
  const context = await browser.newContext()
  const stranger = await context.newPage()
  await signInNewDeveloper(stranger, "Stranger")
  const response = await stranger.goto(`/projects/${ref}`)
  expect(response?.status()).toBe(404)
  await stranger.goto("/projects")
  await expect(stranger.getByText("No projects yet", { exact: true })).toBeVisible()
  await context.close()
})

test("production projects refuse http://localhost redirect URIs", async ({ page }) => {
  await signInNewDeveloper(page, "Production Owner")
  await createProject(page, "Live app", "Production")
  await page.getByRole("link", { name: "New application" }).click()
  await page.getByLabel("Application name").fill("Live web")
  await page.getByLabel("Redirect URIs").fill(CALLBACK)
  await page.getByRole("button", { name: "Create application" }).click()
  await expect(page.getByRole("main").getByRole("alert")).toContainText("development projects only")

  await page.getByLabel("Redirect URIs").fill("https://live-app.example.com/api/auth/callback/ezauth")
  await page.getByRole("button", { name: "Create application" }).click()
  await expect(page.getByText("Live web is registered")).toBeVisible()
})
