/**
 * GitHub and magic links on the hosted pages (Roadmap 4.4). A developer saves the project's GitHub
 * credentials in the console and turns on GitHub and magic links, with password sign-in off. An end user of
 * the project's application then signs in with an emailed link and returns to the application with a code
 * (openid-client exchanges it). "Continue with GitHub" sends the browser to GitHub with the project's own
 * OAuth app; GitHub itself is not called: the test answers as GitHub does when the user cancels. axe finds
 * no WCAG 2.2 A/AA violation.
 *
 * Needs both apps (playwright.config.ts), with the same EZAUTH_ENCRYPTION_KEYS: the console encrypts the
 * GitHub secret and the hosted auth app decrypts it. The full GitHub round trip, with GitHub's API stubbed,
 * is in packages/tenancy/src/tenant.test.ts.
 */
import { randomBytes } from "node:crypto"
import { createServer, type Server } from "node:http"
import { expect, type Page, test } from "@playwright/test"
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
// Not hosted-auth.spec.ts's port: the two files may run at the same time.
const CALLBACK = "http://localhost:3998/callback"
const GITHUB_CLIENT_ID = `Ov23liE2e${randomBytes(4).toString("hex")}`
const endUser = (name: string) => `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@${DOMAIN}`

let ref: string
let config: oidc.Configuration
let app: Server

/** The application's side: an authorization request with PKCE, and the code exchange at its callback. */
async function startSignIn() {
  const verifier = oidc.randomPKCECodeVerifier()
  const state = oidc.randomState()
  const nonce = oidc.randomNonce()
  const url = oidc.buildAuthorizationUrl(config, {
    redirect_uri: CALLBACK,
    scope: "openid profile email",
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    state,
    nonce,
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
      return tokens.claims()
    },
  }
}

/** Asks for a sign-in link on the open sign-in page and returns the link from the development mailbox. */
async function emailLink(page: Page, email: string) {
  await page.getByLabel("Email").fill(email)
  await page.getByRole("button", { name: "Email me a sign-in link" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Check your email" })).toBeVisible()
  await expect(page.getByText(`We sent a sign-in link to ${email}.`)).toBeVisible()
  return linkFor(email, "magic-link")
}

test.beforeAll(async ({ browser }, testInfo) => {
  // A cold dev server compiles every console page on its first visit (slow in CI).
  testInfo.setTimeout(120_000)
  app = createServer((_, response) => {
    response.setHeader("content-type", "text/html")
    response.end("<!doctype html><title>App</title><p>Back in the app</p>")
  })
  await new Promise<void>((resolve) => app.listen(new URL(CALLBACK).port, resolve))
  const context = await browser.newContext()
  const page = await context.newPage()
  await signInNewDeveloper(page, "Link Owner")
  ref = await createProject(page, "Link App", "Development")

  await page.getByRole("link", { name: "New application" }).click()
  await page.getByLabel("Application name").fill("Link Web")
  await page.getByLabel("Redirect URIs", { exact: true }).fill(CALLBACK)
  await page.getByRole("button", { name: "Create application" }).click()
  await expect(page.getByText("Link Web is registered")).toBeVisible()
  const field = (name: string) =>
    page.getByText(name, { exact: true }).locator("..").locator("code").textContent() as Promise<string>
  const clientId = await field("Client ID")
  const secret = await field("Client secret")

  await page.goto(`/projects/${ref}/sign-in-methods`)
  await page.getByLabel("GitHub client ID").fill(GITHUB_CLIENT_ID)
  await page.getByLabel("GitHub client secret").fill(`e2e-github-secret-${randomBytes(16).toString("hex")}`)
  await page.getByRole("button", { name: "Save GitHub credentials" }).click()
  await expect(page.getByText("GitHub credentials saved.")).toBeVisible()
  await page.getByRole("switch", { name: "Magic link" }).click()
  await page.getByRole("switch", { name: "GitHub" }).click()
  await page.getByRole("switch", { name: "Email and password" }).click()
  await page.getByRole("button", { name: "Save sign-in methods" }).click()
  await expect(page.getByText("Sign-in methods saved.")).toBeVisible()
  await context.close()

  config = await oidc.discovery(
    new URL(`${AUTH}/p/${ref}`),
    clientId,
    undefined,
    oidc.ClientSecretBasic(secret),
    { execute: [oidc.allowInsecureRequests] },
  )
})

test.afterAll(() => new Promise<void>((resolve) => app.close(() => resolve())))

test("a project without passwords offers GitHub and an emailed link, and nothing else", async ({ page }) => {
  await page.goto((await startSignIn()).url)
  await expect(page).toHaveURL(new RegExp(`^${AUTH}/p/${ref}/sign-in\\?`))
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Link App" })).toBeVisible()
  await expect(page.getByText("to continue to Link Web")).toBeVisible()
  await expect(page.getByRole("button", { name: "Continue with GitHub" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Continue with Google" })).toHaveCount(0)
  await expect(page.getByLabel("Email")).toBeVisible()
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0)
  await expect(page.getByRole("link", { name: "Sign up" })).toHaveCount(0)
  expect(await violations(page)).toEqual([])
  // Accounts are created by the link or GitHub here, so the sign-up page sends the user back.
  await page.goto(`${AUTH}/p/${ref}/sign-up`)
  await expect(page).toHaveURL(`${AUTH}/p/${ref}/sign-in`)
})

test("an end user signs in with an emailed link and returns to the application", async ({ page }) => {
  const email = endUser("magic")
  const signIn = await startSignIn()
  await page.goto(signIn.url)
  const link = await emailLink(page, email)
  expect(await violations(page)).toEqual([])

  // The link creates the account (the email is verified by opening it) and continues the request.
  await page.goto(link)
  const claims = await signIn.finish(page)
  expect(claims?.email).toBe(email)
  expect(claims?.email_verified).toBe(true)
  expect(claims?.iss).toBe(`${AUTH}/p/${ref}`)

  // It works once.
  await page.goto(link)
  await expect(page.getByRole("heading", { level: 1, name: "This link does not work" })).toBeVisible()
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This link is invalid or has expired")
  expect(await violations(page)).toEqual([])
})

test("GitHub sign-in uses the project's own GitHub app, and a cancelled one comes back", async ({ page }) => {
  let github: URL | undefined
  // Stands in for GitHub: the user presses Cancel, and GitHub sends them back to the callback with the state.
  const isGitHub = (url: URL) =>
    url.origin === "https://github.com" && url.pathname === "/login/oauth/authorize"
  await page.route(isGitHub, (route) => {
    github = new URL(route.request().url())
    const back = new URL(`${AUTH}/p/${ref}/callback/github`)
    back.searchParams.set("error", "access_denied")
    back.searchParams.set("state", github.searchParams.get("state") ?? "")
    return route.fulfill({ status: 302, headers: { location: back.href } })
  })
  const signIn = await startSignIn()
  await page.goto(signIn.url)
  await page.getByRole("button", { name: "Continue with GitHub" }).click()

  await expect(page.getByRole("main").getByRole("alert")).toContainText("Sign-in was cancelled")
  expect(github?.searchParams.get("client_id")).toBe(GITHUB_CLIENT_ID)
  expect(github?.searchParams.get("redirect_uri")).toBe(`${AUTH}/p/${ref}/callback/github`)
  expect(github?.searchParams.get("scope")?.split(" ")).toEqual(expect.arrayContaining(["user:email"]))
  expect(new URL(page.url()).pathname).toBe(`/p/${ref}/sign-in`)
  await expect(page.getByText("to continue to Link Web")).toBeVisible()
  expect(await violations(page)).toEqual([])

  // The application's request still works from here.
  const email = endUser("after-github")
  await page.goto(await emailLink(page, email))
  expect((await signIn.finish(page))?.email).toBe(email)
})
