/**
 * The console shell (Roadmap 2.4): every signed-in page shares the top bar, sidebar and account menu; under
 * 1024 px the sidebar is a drawer; signed-out visitors go to sign-in; axe finds no WCAG 2.2 A/AA violation
 * on any page in either theme, at desktop and phone widths.
 */
import { expect, test } from "@playwright/test"
import { deleteCreatedDevelopers, signInNewDeveloper, violations } from "./helpers"

deleteCreatedDevelopers()

const pages = [
  { path: "/dashboard", link: "Overview", heading: /^Welcome, / },
  { path: "/projects", link: "Projects", heading: "Projects" },
  { path: "/teams", link: "Teams", heading: "Teams" },
  { path: "/settings", link: "Settings", heading: "Settings" },
]

const desktop = { width: 1280, height: 800 }
const phone = { width: 390, height: 844 }

test("signed-out visitors go to sign-in from every console page", async ({ page }) => {
  for (const { path } of pages) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/sign-in$/)
  }
})

test("the sidebar opens every page and marks the current one", async ({ page }) => {
  await page.setViewportSize(desktop)
  await signInNewDeveloper(page)

  // The first Tab reaches the skip link, which moves focus to the content.
  await page.keyboard.press("Tab")
  const skip = page.getByRole("link", { name: "Skip to content" })
  await expect(skip).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("main")).toBeFocused()

  const nav = page.getByRole("navigation", { name: "Console" })
  for (const { path, link, heading } of pages) {
    await nav.getByRole("link", { name: link }).click()
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible()
    await expect(nav.getByRole("link", { name: link })).toHaveAttribute("aria-current", "page")
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1)
  }
})

test("the account menu shows who is signed in, opens settings and signs out", async ({ page }) => {
  await page.setViewportSize(desktop)
  const email = await signInNewDeveloper(page, "Ada Lovelace")
  await expect(page.getByTestId("signed-in-as")).toHaveText(email)

  const account = page.getByRole("button", { name: `Account menu for ${email}` })
  await account.click()
  const menu = page.getByRole("menu")
  await expect(menu).toContainText("Ada Lovelace")
  await expect(menu).toContainText(email)
  expect(await violations(page, '[role="menu"]')).toEqual([])
  await menu.getByRole("menuitem", { name: "Account settings" }).click()
  await expect(page).toHaveURL(/\/settings$/)
  const profile = page.getByRole("main")
  await expect(profile).toContainText("Ada Lovelace")
  await expect(profile).toContainText(email)
  await expect(profile).toContainText("Verified")

  await account.click()
  await page.getByRole("menuitem", { name: "Sign out" }).click()
  await expect(page).toHaveURL(/\/sign-in$/)
  await page.goto("/settings")
  await expect(page).toHaveURL(/\/sign-in$/)
})

test("on a phone the navigation is a drawer that traps focus and closes after navigating", async ({
  page,
}) => {
  await page.setViewportSize(phone)
  await signInNewDeveloper(page)
  await expect(page.getByRole("complementary")).toBeHidden()

  const open = page.getByRole("button", { name: "Open menu" })
  await open.click()
  const drawer = page.getByRole("dialog", { name: "Menu" })
  await expect(drawer).toBeVisible()
  await expect(drawer.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page")
  expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true)
  expect(await violations(page, '[role="dialog"]')).toEqual([])
  await page.keyboard.press("Escape")
  await expect(drawer).toBeHidden()
  await expect(open).toBeFocused()

  await open.click()
  await drawer.getByRole("link", { name: "Teams" }).click()
  await expect(page).toHaveURL(/\/teams$/)
  await expect(drawer).toBeHidden()
  await expect(page.getByRole("heading", { level: 1, name: "Teams" })).toBeVisible()
})

for (const colorScheme of ["light", "dark"] as const) {
  for (const [label, viewport] of [
    ["desktop", desktop],
    ["phone", phone],
  ] as const) {
    test(`console pages have no WCAG violations (${colorScheme}, ${label})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      await page.setViewportSize(viewport)
      await signInNewDeveloper(page)
      for (const { path } of pages) {
        await page.goto(path)
        await page.waitForLoadState("networkidle")
        expect({ path, violations: await violations(page) }).toEqual({ path, violations: [] })
      }
    })
  }
}
