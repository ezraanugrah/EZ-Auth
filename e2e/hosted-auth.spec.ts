/**
 * Hosted pages (Roadmap 4.2, 4.3, 4.5): a developer registers an application and brands the project in the
 * console. An end user of that application then signs up, verifies the email, signs in, resets the password
 * and allows access on the project's hosted pages, and the application gets tokens for them each time
 * (authorization code + PKCE with openid-client). The application then signs the user out of the hosted
 * session (RP-initiated logout). axe finds no WCAG 2.2 A/AA violation on any page.
 *
 * Needs both apps: the console (baseURL) and the hosted auth app on AUTH_URL (playwright.config.ts).
 */
import { createServer, type Server } from "node:http"
import { type BrowserContext, expect, type Page, test } from "@playwright/test"
import * as oidc from "openid-client"
import {
  createProject,
  DOMAIN,
  deleteCreatedDevelopers,
  linkFor,
  signInNewDeveloper,
  violations,
} from "./helpers"

deleteCreatedDevelopers()
test.describe.configure({ mode: "serial" })

const AUTH = "http://localhost:3001"
const CALLBACK = "http://localhost:3999/callback"
const POST_LOGOUT = "http://localhost:3999/signed-out"
const BRAND = "#7c3aed"
const password = "end user passphrase 1"
const endUser = `end-user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@${DOMAIN}`

let ref: string
let config: oidc.Configuration
/** The developer's browser session, kept for the theme test. */
let owner: BrowserContext
/** The application: its callback page (it exchanges the code from the test, with openid-client). */
let app: Server
/** The ID token of the last finished sign-in: the application's hint when it signs the user out. */
let lastIdToken: string

/** The application's side: an authorization request with PKCE, and the code exchange at its callback. */
async function startSignIn(extra: Record<string, string> = {}) {
  const verifier = oidc.randomPKCECodeVerifier()
  const state = oidc.randomState()
  const nonce = oidc.randomNonce()
  const url = oidc.buildAuthorizationUrl(config, {
    redirect_uri: CALLBACK,
    scope: "openid profile email offline_access",
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    state,
    nonce,
    ...extra,
  })
  return {
    url: url.href,
    finish: async (page: Page) => {
      await expect(page).toHaveURL((url) => url.href.startsWith(`${CALLBACK}?`), { timeout: 30_000 })
      const tokens = await oidc.authorizationCodeGrant(config, new URL(page.url()), {
        pkceCodeVerifier: verifier,
        expectedState: state,
        expectedNonce: nonce,
        idTokenExpected: true,
      })
      lastIdToken = tokens.id_token as string
      return tokens.claims()
    },
  }
}

test.beforeAll(async ({ browser }, testInfo) => {
  // A cold dev server compiles every console page on its first visit (slow in CI).
  testInfo.setTimeout(120_000)
  app = createServer((_, response) => {
    response.setHeader("content-type", "text/html")
    response.end("<!doctype html><title>App</title><p>Back in the app</p>")
  })
  await new Promise<void>((resolve) => app.listen(new URL(CALLBACK).port, resolve))
  owner = await browser.newContext()
  const page = await owner.newPage()
  await signInNewDeveloper(page, "Hosted Owner")
  ref = await createProject(page, "Hosted App", "Development")

  await page.getByRole("link", { name: "New application" }).click()
  await page.getByLabel("Application name").fill("Hosted Web")
  await page.getByLabel("Redirect URIs", { exact: true }).fill(CALLBACK)
  await page.getByLabel("Post-logout redirect URIs").fill(POST_LOGOUT)
  await page.getByRole("button", { name: "Create application" }).click()
  await expect(page.getByText("Hosted Web is registered")).toBeVisible()
  const field = (name: string) =>
    page.getByText(name, { exact: true }).locator("..").locator("code").textContent() as Promise<string>
  const clientId = await field("Client ID")
  const secret = await field("Client secret")

  await page.goto(`/projects/${ref}/branding`)
  await page.getByRole("textbox", { name: "Primary color", exact: true }).fill(BRAND)
  await page.getByRole("button", { name: "Save branding" }).click()
  await expect(page.getByText("Branding saved.")).toBeVisible()
  await page.close()

  config = await oidc.discovery(
    new URL(`${AUTH}/p/${ref}`),
    clientId,
    undefined,
    oidc.ClientSecretBasic(secret),
    { execute: [oidc.allowInsecureRequests] },
  )
})

test.afterAll(() => new Promise<void>((resolve) => app.close(() => resolve())))

test("an end user signs up on the hosted pages and returns to the application signed in", async ({
  page,
}) => {
  const signIn = await startSignIn()
  await page.goto(signIn.url)
  await expect(page).toHaveURL(new RegExp(`^${AUTH}/p/${ref}/sign-in\\?`))
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Hosted App" })).toBeVisible()
  await expect(page.getByText("to continue to Hosted Web")).toBeVisible()
  // The project's color on the primary button, with readable text. The theme follows the system (light).
  const submit = page.getByRole("button", { name: "Continue" })
  await expect(submit).toHaveCSS("background-color", "rgb(124, 58, 237)")
  await expect(submit).toHaveCSS("color", "rgb(255, 255, 255)")
  expect(await violations(page)).toEqual([])

  await page.getByRole("link", { name: "Sign up" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Create your Hosted App account" })).toBeVisible()
  await expect(page.getByText("to continue to Hosted Web")).toBeVisible()
  expect(await violations(page)).toEqual([])
  await page.getByLabel("Name").fill("End User")
  await page.getByLabel("Email").fill(endUser)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Create account" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Check your email" })).toBeVisible()
  expect(await violations(page)).toEqual([])

  // The verification link signs the user in and goes back to the application with a code.
  await page.goto(await linkFor(endUser, "verify-email"))
  const claims = await signIn.finish(page)
  expect(claims?.email).toBe(endUser)
  expect(claims?.email_verified).toBe(true)
  expect(claims?.iss).toBe(`${AUTH}/p/${ref}`)
})

test("an end user signs in, even after the page's signature has run out", async ({ page }) => {
  await page.clock.install()
  const signIn = await startSignIn()
  await page.goto(signIn.url)
  await page.getByLabel("Email").fill(endUser)
  await page.getByLabel("Password", { exact: true }).fill("not the password")
  await page.getByRole("button", { name: "Continue" }).click()
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Wrong email or password.")

  // Two minutes later the signature (60 s) has run out: the page asks for a fresh one before sending.
  await page.clock.fastForward("02:00")
  const renewed = page.waitForRequest(
    (request) =>
      request.url().startsWith(`${AUTH}/p/${ref}/oauth2/authorize?`) &&
      (request.headers().accept ?? "").includes("application/json"),
  )
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Continue" }).click()
  await renewed
  const claims = await signIn.finish(page)
  expect(claims?.email).toBe(endUser)

  // One hosted session for the project: the next request needs no sign-in at all.
  const again = await startSignIn()
  await page.goto(again.url)
  expect((await again.finish(page))?.email).toBe(endUser)
})

test("an end user resets the password and signs in with the new one", async ({ page }) => {
  const signIn = await startSignIn()
  await page.goto(signIn.url)
  await page.getByRole("link", { name: "Forgot password?" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Reset your password" })).toBeVisible()
  expect(await violations(page)).toEqual([])
  await page.getByLabel("Email").fill(endUser)
  await page.getByRole("button", { name: "Send the link" }).click()
  await expect(page.getByText("If an account uses this email, we sent it a link.")).toBeVisible()

  await page.goto(await linkFor(endUser, "reset-password"))
  await expect(page).toHaveURL(new RegExp(`^${AUTH}/p/${ref}/new-password\\?`))
  await expect(page.getByRole("heading", { level: 1, name: "Choose a new password" })).toBeVisible()
  expect(await violations(page)).toEqual([])
  await page.getByLabel("New password", { exact: true }).fill("a brand new passphrase 2")
  await page.getByRole("button", { name: "Set password" }).click()
  await expect(page.getByText("Your new password is set.")).toBeVisible()

  // "Sign in" resumes the application's request: the sign-in page, then the application.
  await page.getByRole("link", { name: "Sign in" }).click()
  await expect(page).toHaveURL(new RegExp(`^${AUTH}/p/${ref}/sign-in\\?`))
  await page.getByLabel("Email").fill(endUser)
  await page.getByLabel("Password", { exact: true }).fill("a brand new passphrase 2")
  await page.getByRole("button", { name: "Continue" }).click()
  expect((await signIn.finish(page))?.email).toBe(endUser)

  // The old link is used up.
  await page.goto(await linkFor(endUser, "reset-password"))
  await expect(page.getByRole("heading", { level: 1, name: "This link does not work" })).toBeVisible()
})

test("an application can still ask for consent, and the user can deny it", async ({ page }) => {
  const signIn = await startSignIn()
  await page.goto(signIn.url)
  await page.getByLabel("Email").fill(endUser)
  await page.getByLabel("Password", { exact: true }).fill("a brand new passphrase 2")
  await page.getByRole("button", { name: "Continue" }).click()
  await signIn.finish(page)

  const asked = await startSignIn({ prompt: "consent" })
  await page.goto(asked.url)
  await expect(page).toHaveURL(new RegExp(`^${AUTH}/p/${ref}/consent\\?`))
  await expect(
    page.getByRole("heading", { level: 1, name: "Hosted Web wants to access your account" }),
  ).toBeVisible()
  await expect(page.getByText("See your email address")).toBeVisible()
  expect(await violations(page)).toEqual([])
  await page.getByRole("button", { name: "Allow" }).click()
  expect((await asked.finish(page))?.email).toBe(endUser)

  const denied = await startSignIn({ prompt: "consent" })
  await page.goto(denied.url)
  await page.getByRole("button", { name: "Deny" }).click()
  await expect(page).toHaveURL((url) => url.href.startsWith(`${CALLBACK}?`))
  expect(new URL(page.url()).searchParams.get("error")).toBe("access_denied")
})

test("the application signs the user out of the hosted session (Roadmap 4.5)", async ({ page }) => {
  const signInOnPage = async () => {
    await page.getByLabel("Email").fill(endUser)
    await page.getByLabel("Password", { exact: true }).fill("a brand new passphrase 2")
    await page.getByRole("button", { name: "Continue" }).click()
  }
  const signIn = await startSignIn()
  await page.goto(signIn.url)
  await signInOnPage()
  await signIn.finish(page)

  // With the ID token as its hint, the application gets the user back at once, with its state.
  const withHint = { id_token_hint: lastIdToken, post_logout_redirect_uri: POST_LOGOUT, state: "bye" }
  await page.goto(oidc.buildEndSessionUrl(config, withHint).href)
  await expect(page).toHaveURL(`${POST_LOGOUT}?state=bye`)
  await expect(page.getByText("Back in the app")).toBeVisible()

  // The hosted session has ended: the next authorization needs a sign-in again.
  const next = await startSignIn()
  await page.goto(next.url)
  await expect(page).toHaveURL(new RegExp(`^${AUTH}/p/${ref}/sign-in\\?`))
  await signInOnPage()
  await next.finish(page)

  // Without a hint, the user confirms on the project's own page first.
  const withoutHint = { post_logout_redirect_uri: POST_LOGOUT, state: "asked" }
  await page.goto(oidc.buildEndSessionUrl(config, withoutHint).href)
  await expect(page).toHaveURL(`${AUTH}/p/${ref}/confirm-sign-out`)
  await expect(page.getByRole("heading", { level: 1, name: "Sign out of Hosted App?" })).toBeVisible()
  await expect(page.getByText(`You're signed in as ${endUser}.`)).toBeVisible()
  const confirm = page.getByRole("button", { name: "Sign out" })
  await expect(confirm).toHaveCSS("background-color", "rgb(124, 58, 237)")
  expect(await violations(page)).toEqual([])
  await confirm.click()
  await expect(page).toHaveURL(`${POST_LOGOUT}?state=asked`)

  // With nowhere registered to return to, the user stays on the project's signed-out page.
  await page.goto(oidc.buildEndSessionUrl(config, {}).href)
  await expect(page.getByRole("heading", { level: 1, name: "You're signed out of Hosted App" })).toBeVisible()
  await page.getByRole("button", { name: "Continue" }).click()
  await expect(page).toHaveURL(`${AUTH}/p/${ref}/signed-out`)
  await expect(page.getByRole("heading", { level: 1, name: "You're signed out of Hosted App" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Sign in again" })).toBeVisible()
  expect(await violations(page)).toEqual([])
})

test("the project's theme wins over the system's, and unknown projects answer 404", async ({ page }) => {
  // So far the pages followed the system (light). The developer now chooses dark.
  const settings = await owner.newPage()
  await settings.goto(`/projects/${ref}/branding`)
  await settings.getByRole("radio", { name: /^Dark/ }).check()
  await settings.getByRole("button", { name: "Save branding" }).click()
  await expect(settings.getByText("Branding saved.")).toBeVisible()
  await owner.close()

  await page.emulateMedia({ colorScheme: "light" })
  await page.goto(`${AUTH}/p/${ref}/sign-in`)
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Hosted App" })).toBeVisible()
  await expect(page.locator("main").locator("..")).toHaveClass(/\bdark\b/)
  await expect(page.locator("main").locator("..")).toHaveCSS("background-color", "rgb(9, 9, 11)")
  expect(await violations(page)).toEqual([])
  await page.goto(`${AUTH}/p/${ref}/sign-up`)
  expect(await violations(page)).toEqual([])

  expect((await page.goto(`${AUTH}/p/p_doesnotexist0000/sign-in`))?.status()).toBe(404)
})
