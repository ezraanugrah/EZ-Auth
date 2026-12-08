/**
 * Sign-in methods and branding (Roadmap 3.2): a developer turns methods on and off, saves GitHub
 * credentials whose secret never comes back to the browser, removes them again, and brands the hosted
 * sign-in page with a live preview. Another developer cannot open these pages. axe finds no WCAG 2.2 A/AA
 * violation.
 *
 * Needs AUTH_URL and a valid EZAUTH_ENCRYPTION_KEYS in the console's environment.
 */
import { randomBytes } from "node:crypto"
import { expect, test } from "@playwright/test"
import { createProject, deleteCreatedDevelopers, signInNewDeveloper, violations } from "./helpers"

deleteCreatedDevelopers()

test("a developer chooses sign-in methods and saves GitHub credentials that never come back", async ({
  page,
  browser,
}) => {
  // Two developers, a project and eight saves, each checked with axe: longer than most tests.
  test.slow()
  await signInNewDeveloper(page, "Methods Owner")
  const ref = await createProject(page, "Methods app", "Development")
  const tabs = page.getByRole("navigation", { name: "Project" })
  await expect(tabs.getByRole("link", { name: "Setup" })).toHaveAttribute("aria-current", "page")
  await tabs.getByRole("link", { name: "Sign-in methods" }).click()
  // The dev server compiles a page on its first visit, which can take longer than the default 5 s.
  await expect(page).toHaveURL(new RegExp(`/projects/${ref}/sign-in-methods$`), { timeout: 30_000 })
  await expect(tabs.getByRole("link", { name: "Sign-in methods" })).toHaveAttribute("aria-current", "page")

  const password = page.getByRole("switch", { name: "Email and password" })
  const magicLink = page.getByRole("switch", { name: "Magic link" })
  const github = page.getByRole("switch", { name: "GitHub" })
  await expect(password).toBeChecked()
  await expect(github).toBeDisabled()
  await expect(page.getByText("Save your GitHub credentials below first.")).toBeVisible()
  expect(await violations(page)).toEqual([])

  // At least one method stays on.
  await password.click()
  await page.getByRole("button", { name: "Save sign-in methods" }).click()
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Keep at least one sign-in method on.",
  )
  await magicLink.click()
  await page.getByRole("button", { name: "Save sign-in methods" }).click()
  await expect(page.getByText("Sign-in methods saved.")).toBeVisible()
  await page.reload()
  await expect(password).not.toBeChecked()
  await expect(magicLink).toBeChecked()

  // GitHub credentials: the callback URL to register, a write-only secret.
  await expect(page.getByRole("main")).toContainText(`/p/${ref}/callback/github`)
  const secret = `e2e-github-secret-${randomBytes(16).toString("hex")}`
  await page.getByLabel("GitHub client ID").fill("Ov23liE2eClient")
  await page.getByLabel("GitHub client secret").fill(secret)
  await page.getByRole("button", { name: "Save GitHub credentials" }).click()
  await expect(page.getByText("GitHub credentials saved.")).toBeVisible()
  await expect(page.getByLabel("GitHub client secret")).toHaveValue("")
  await expect(page.getByLabel("GitHub client ID")).toHaveValue("Ov23liE2eClient")
  expect(await page.content()).not.toContain(secret)
  await page.reload()
  expect(await page.content()).not.toContain(secret)
  await expect(page.getByText(/Saved and encrypted on/)).toBeVisible()
  expect(await violations(page)).toEqual([])

  // Now GitHub can be turned on.
  await expect(github).toBeEnabled()
  await github.click()
  await page.getByRole("button", { name: "Save sign-in methods" }).click()
  await expect(page.getByText("Sign-in methods saved.")).toBeVisible()
  await page.reload()
  await expect(github).toBeChecked()

  // Removing the credentials asks first, then turns GitHub off.
  await page.getByRole("button", { name: "Remove", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Remove the GitHub credentials?" })
  await expect(dialog).toBeVisible()
  expect(await violations(page)).toEqual([])
  await dialog.getByRole("button", { name: "Remove GitHub" }).click()
  await expect(dialog).toBeHidden()
  await expect(github).toBeDisabled()
  await expect(github).not.toBeChecked()
  await expect(page.getByLabel("GitHub client ID")).toHaveValue("")

  // Someone else signed in cannot open the project's settings.
  const context = await browser.newContext()
  const stranger = await context.newPage()
  await signInNewDeveloper(stranger, "Settings Stranger")
  expect((await stranger.goto(`/projects/${ref}/sign-in-methods`))?.status()).toBe(404)
  expect((await stranger.goto(`/projects/${ref}/branding`))?.status()).toBe(404)
  await context.close()
})

test("a developer brands the hosted sign-in page and sees it in the preview", async ({ page }) => {
  await signInNewDeveloper(page, "Brand Owner")
  const ref = await createProject(page, "Brand app", "Production")
  await page.getByRole("navigation", { name: "Project" }).getByRole("link", { name: "Branding" }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${ref}/branding$`), { timeout: 30_000 })
  const preview = page.getByTestId("sign-in-preview")
  await expect(preview).toContainText("Sign in to Brand app")
  expect(await violations(page)).toEqual([])

  // A mid-tone color is refused in the form; the preview keeps the default accent.
  const color = page.getByRole("textbox", { name: "Primary color", exact: true })
  // The preview is inert (outside the accessibility tree), so it is queried by element.
  const button = preview.locator("button", { hasText: "Continue" })
  const defaultBackground = await button.evaluate((el) => getComputedStyle(el).backgroundColor)
  await color.fill("#777777")
  await expect(page.getByText(/Button text would be hard to read/)).toBeVisible()
  await expect(button).toHaveCSS("background-color", defaultBackground)

  await color.fill("#0f766e")
  await expect(page.getByText(/Button text would be hard to read/)).toBeHidden()
  await expect(button).toHaveCSS("background-color", "rgb(15, 118, 110)")
  await expect(button).toHaveCSS("color", "rgb(255, 255, 255)")
  await page.getByRole("radio", { name: /^Dark/ }).check()
  await expect(preview).toHaveClass(/\bdark\b/)

  // The server refuses what the rules refuse.
  const logo = page.getByRole("textbox", { name: "Logo URL" })
  await logo.fill("http://cdn.example.com/logo.png")
  await page.getByRole("button", { name: "Save branding" }).click()
  await expect(page.getByRole("main").getByRole("alert")).toContainText("The logo URL must use https.")

  await logo.fill("https://cdn.example.com/logo.png")
  await expect(preview.locator("img")).toHaveAttribute("src", "https://cdn.example.com/logo.png")
  await page.getByRole("button", { name: "Save branding" }).click()
  await expect(page.getByText("Branding saved.")).toBeVisible()
  expect(await violations(page)).toEqual([])

  await page.reload()
  await expect(logo).toHaveValue("https://cdn.example.com/logo.png")
  await expect(color).toHaveValue("#0f766e")
  await expect(page.getByRole("radio", { name: /^Dark/ })).toBeChecked()
  await expect(preview).toHaveClass(/\bdark\b/)
})
