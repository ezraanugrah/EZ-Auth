/**
 * The component catalog (development only) passes axe's WCAG 2.2 A/AA rules in both themes, with the page
 * in light and in dark mode, and its overlays are accessible when open (docs/DESIGN_SYSTEM.md §3).
 */
import AxeBuilder from "@axe-core/playwright"
import { expect, type Page, test } from "@playwright/test"

const wcag = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

async function violations(page: Page, include?: string) {
  const builder = new AxeBuilder({ page }).withTags(wcag)
  if (include) builder.include(include)
  const { violations } = await builder.analyze()
  return violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => n.target.join(" ")),
  }))
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`page in ${colorScheme} mode`, () => {
    test.use({ colorScheme })

    test("has no WCAG violations in either theme", async ({ page }) => {
      await page.goto("/dev/catalog")
      // Analyse the hydrated page, as users get it.
      await page.waitForLoadState("networkidle")
      await expect(page.getByRole("heading", { name: "Component catalog" })).toBeVisible()
      for (const theme of ["light", "dark"]) {
        await expect(page.locator(`[data-theme-section="${theme}"]`)).toBeVisible()
      }
      expect(await violations(page)).toEqual([])
    })
  })
}

test("dialog: titled, focus inside, Escape closes and returns focus", async ({ page }) => {
  await page.goto("/dev/catalog")
  const section = page.locator('[data-theme-section="light"]')
  const trigger = section.getByRole("button", { name: "Open dialog" })
  await trigger.click()
  const dialog = page.getByRole("dialog", { name: "Rotate client secret?" })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused()
  expect(await violations(page, '[role="dialog"]')).toEqual([])
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
})

test("menu: opens from the keyboard and has no violations", async ({ page }) => {
  await page.goto("/dev/catalog")
  const trigger = page.locator('[data-theme-section="dark"]').getByRole("button", { name: "Acme team" })
  await trigger.focus()
  await page.keyboard.press("Enter")
  const menu = page.getByRole("menu")
  await expect(menu).toBeVisible()
  await expect(menu.getByRole("menuitem", { name: "Delete team" })).toBeVisible()
  expect(await violations(page, '[role="menu"]')).toEqual([])
  await page.keyboard.press("Escape")
  await expect(menu).toBeHidden()
})

test("password input toggles visibility with a labelled button", async ({ page }) => {
  await page.goto("/dev/catalog")
  const section = page.locator('[data-theme-section="light"]')
  const password = section.getByLabel("Password", { exact: true }).first()
  await password.fill("correct horse battery staple")
  await expect(password).toHaveAttribute("type", "password")
  await section.getByRole("button", { name: "Show password" }).first().click()
  await expect(password).toHaveAttribute("type", "text")
  await expect(section.getByRole("button", { name: "Hide password" }).first()).toHaveAttribute(
    "aria-pressed",
    "true",
  )
})
