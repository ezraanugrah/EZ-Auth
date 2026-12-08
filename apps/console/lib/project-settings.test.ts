/**
 * Sign-in methods, social credentials and branding (Roadmap 3.2) against a real PostgreSQL database and
 * the real tenant runtime: the rules, client secrets encrypted at rest and never read back or audited,
 * the config version bumped on every save, and the runtime refusing password sign-up once it is off.
 *
 * Needs TEST_DATABASE_URL (a `*_test` database; migrations are applied, nothing is dropped).
 */
import { randomBytes } from "node:crypto"
import { createSecretBox, newId, randomToken } from "@ezauth/crypto"
import { consoleTables, identityDatabase } from "@ezauth/db"
import { runMigrations } from "@ezauth/db/migrate"
import { createTenantRuntime, projectLoader } from "@ezauth/tenancy"
import { logoUrlProblem, normalizeColor, parseBrand, parseMethods } from "@ezauth/tenancy/settings"
import { asc, eq, inArray, like } from "drizzle-orm"
import pg from "pg"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  getProjectSettings,
  removeSocialConnection,
  saveBranding,
  saveMethods,
  saveSocialConnection,
  socialCallbackUrl,
  validateBrand,
} from "./project-settings.ts"
import { createProject, InputError, type ProjectSummary } from "./projects.ts"

describe("branding rules", () => {
  it("accepts an https logo, a readable color and a theme; empty fields mean the defaults", () => {
    expect(
      validateBrand({ logoUrl: " https://cdn.example.test/logo.svg ", color: "#1D4ED8", theme: "dark" }),
    ).toEqual({ logoUrl: "https://cdn.example.test/logo.svg", color: "#1d4ed8", theme: "dark" })
    expect(validateBrand({ logoUrl: "", color: "", theme: "auto" })).toEqual({
      logoUrl: null,
      color: null,
      theme: "auto",
    })
    expect(normalizeColor("#FC0")).toBe("#ffcc00")
  })

  it("refuses other schemes, credentials in URLs, unreadable or malformed colors and unknown themes", () => {
    const refuse = (input: Partial<Record<"logoUrl" | "color" | "theme", string>>) => () =>
      validateBrand({ logoUrl: "", color: "", theme: "auto", ...input })
    expect(refuse({ logoUrl: "http://cdn.example.test/logo.png" })).toThrow("must use https")
    expect(refuse({ logoUrl: "javascript:alert(1)" })).toThrow("must use https")
    expect(refuse({ logoUrl: "https://user:pass@cdn.example.test/l.png" })).toThrow("user name or password")
    expect(refuse({ logoUrl: "logo.png" })).toThrow("full URL")
    expect(refuse({ logoUrl: `https://cdn.example.test/${"a".repeat(2000)}` })).toThrow("at most 2000")
    expect(refuse({ color: "#777777" })).toThrow("hard to read")
    expect(refuse({ color: "red" })).toThrow("hex code")
    expect(refuse({ color: "#2563eb; background: url(x)" })).toThrow("hex code")
    expect(refuse({ theme: "sepia" })).toThrow("auto, light or dark")
    expect(logoUrlProblem("https://cdn.example.test/logo.png")).toBeNull()
  })

  it("reads stored values defensively", () => {
    expect(parseMethods({ password: true, github: "yes" })).toEqual({
      password: true,
      magicLink: false,
      github: false,
      google: false,
    })
    expect(parseBrand({ logoUrl: "http://x.test/l.png", color: "#777777", theme: "neon" })).toEqual({
      logoUrl: null,
      color: null,
      theme: "auto",
    })
    expect(parseBrand(null)).toEqual({ logoUrl: null, color: null, theme: "auto" })
  })

  it("builds the provider callback URL on the hosted auth app", () => {
    expect(socialCallbackUrl("https://auth.example.test/x", "p_0123456789abcdef", "github")).toBe(
      "https://auth.example.test/p/p_0123456789abcdef/callback/github",
    )
  })
})

const url = process.env.TEST_DATABASE_URL
if (!url && process.env.CI) throw new Error("TEST_DATABASE_URL must be set in CI")

describe.skipIf(!url)("project settings in the database", () => {
  const pool = new pg.Pool({ connectionString: url, max: 4 })
  const db = identityDatabase(pool)
  const runtime = createTenantRuntime({
    db,
    authUrl: "https://auth.ezauth.test",
    masterSecret: "test-master-secret-not-used-anywhere-else",
    sendEmail: async () => {},
    loadProject: projectLoader(db),
  })
  const box = createSecretBox(`k1:${randomBytes(32).toString("base64url")}`)
  const ada = { id: newId(), name: "Ada" }
  const DOMAIN = "settings-test.example"

  const configVersion = async (target: ProjectSummary) =>
    (await getProjectSettings(db, target.id)).configVersion
  // In the order they were written: each save is its own transaction, so created_at differs.
  const auditOf = (target: ProjectSummary) =>
    db
      .select()
      .from(consoleTables.auditEvent)
      .where(eq(consoleTables.auditEvent.projectId, target.id))
      .orderBy(asc(consoleTables.auditEvent.createdAt))

  beforeAll(async () => {
    await runMigrations(url as string)
    await db.insert(consoleTables.user).values({
      id: ada.id,
      name: ada.name,
      email: `ada-${ada.id}@${DOMAIN}`,
      emailVerified: true,
    })
  })

  afterAll(async () => {
    const teams = await db
      .select({ id: consoleTables.member.organizationId })
      .from(consoleTables.member)
      .where(eq(consoleTables.member.userId, ada.id))
    const ids = teams.map((team) => team.id)
    if (ids.length > 0) {
      await db.delete(consoleTables.project).where(inArray(consoleTables.project.organizationId, ids))
      await db.delete(consoleTables.organization).where(inArray(consoleTables.organization.id, ids))
    }
    await db.delete(consoleTables.user).where(like(consoleTables.user.email, `%@${DOMAIN}`))
    await pool.end()
  })

  it("turns methods on and off, bumps the config version, and the runtime follows at once", async () => {
    const target = await createProject(db, ada, { name: "Methods", environment: "development" })
    const before = await getProjectSettings(db, target.id)
    expect(before.methods).toEqual({ password: true, magicLink: false, github: false, google: false })

    const signUp = async () =>
      (await runtime.projectAuth(target.ref))?.auth.api.signUpEmail({
        body: { email: `user-${randomToken(6)}@${DOMAIN}`, password: "a long passphrase", name: "User" },
      })
    await expect(signUp()).resolves.toBeTruthy()

    expect(await saveMethods(db, ada, target, { magicLink: "on" })).toEqual({
      password: false,
      magicLink: true,
      github: false,
      google: false,
    })
    expect(await configVersion(target)).toBe(before.configVersion + 1)
    // The next request builds a fresh instance with password sign-up off.
    await expect(signUp()).rejects.toThrow()

    await saveMethods(db, ada, target, { password: "on", magicLink: "on" })
    await expect(signUp()).resolves.toBeTruthy()

    await expect(saveMethods(db, ada, target, {})).rejects.toThrow("at least one")
    await expect(saveMethods(db, ada, target, { password: "on", github: "on" })).rejects.toThrow(
      "Save your GitHub credentials",
    )
    expect((await getProjectSettings(db, target.id)).methods.password).toBe(true)

    const events = await auditOf(target)
    expect(events.filter((e) => e.action === "project.sign_in_methods_updated")).toHaveLength(2)
  })

  it("stores client secrets encrypted, never reads them back and never audits them", async () => {
    const target = await createProject(db, ada, { name: "Social", environment: "development" })
    const secret = `github-secret-${randomToken()}`
    await expect(
      saveSocialConnection({ db, box }, ada, target, "github", { clientId: "Ov23liAbc", clientSecret: "" }),
    ).rejects.toThrow("Enter the GitHub client secret.")
    await saveSocialConnection({ db, box }, ada, target, "github", {
      clientId: " Ov23liAbc ",
      clientSecret: secret,
    })

    const [stored] = await db
      .select()
      .from(consoleTables.socialConnection)
      .where(eq(consoleTables.socialConnection.projectId, target.id))
    expect(stored?.clientId).toBe("Ov23liAbc")
    expect(stored?.keyId).toBe("k1")
    expect(stored?.clientSecretJwe).not.toContain(secret)
    expect(await box.decrypt(stored?.clientSecretJwe as string)).toBe(secret)

    const settings = await getProjectSettings(db, target.id)
    expect(settings.social.github?.clientId).toBe("Ov23liAbc")
    expect(settings.social.google).toBeUndefined()
    expect(JSON.stringify(settings)).not.toContain(secret)
    expect(JSON.stringify(settings)).not.toContain(stored?.clientSecretJwe)

    // Saving without a secret keeps the stored one; a new secret replaces it.
    await saveSocialConnection({ db, box }, ada, target, "github", {
      clientId: "Ov23liXyz",
      clientSecret: "",
    })
    const [kept] = await db
      .select()
      .from(consoleTables.socialConnection)
      .where(eq(consoleTables.socialConnection.projectId, target.id))
    expect(kept).toMatchObject({ clientId: "Ov23liXyz", clientSecretJwe: stored?.clientSecretJwe })
    const replacement = `github-secret-${randomToken()}`
    await saveSocialConnection({ db, box }, ada, target, "github", {
      clientId: "Ov23liXyz",
      clientSecret: replacement,
    })
    const [replaced] = await db
      .select()
      .from(consoleTables.socialConnection)
      .where(eq(consoleTables.socialConnection.projectId, target.id))
    expect(await box.decrypt(replaced?.clientSecretJwe as string)).toBe(replacement)

    await expect(
      saveSocialConnection({ db, box }, ada, target, "google", {
        clientId: "has spaces",
        clientSecret: "x",
      }),
    ).rejects.toThrow(InputError)
    await expect(
      saveSocialConnection({ db, box: null }, ada, target, "google", { clientId: "id", clientSecret: "x" }),
    ).rejects.toThrow("EZAUTH_ENCRYPTION_KEYS")

    const events = await auditOf(target)
    const saved = events.filter((e) => e.action === "project.social_connection_saved")
    expect(saved.map((e) => e.metadata)).toEqual([
      { provider: "github", clientId: "Ov23liAbc", secretChanged: true },
      { provider: "github", clientId: "Ov23liXyz", secretChanged: false },
      { provider: "github", clientId: "Ov23liXyz", secretChanged: true },
    ])
    expect(JSON.stringify(events)).not.toContain(secret)
    expect(JSON.stringify(events)).not.toContain(replacement)
  })

  it("turns a provider on only with credentials, and off when they are removed", async () => {
    const target = await createProject(db, ada, { name: "Removal", environment: "production" })
    await saveSocialConnection({ db, box }, ada, target, "google", {
      clientId: "123-abc.apps.googleusercontent.com",
      clientSecret: `GOCSPX-${randomToken(12)}`,
    })
    await saveMethods(db, ada, target, { google: "on" })
    // Google is the only method on: removing it would leave none.
    await expect(removeSocialConnection(db, ada, target, "google")).rejects.toThrow("Turn on another one")

    await saveMethods(db, ada, target, { password: "on", google: "on" })
    const version = await configVersion(target)
    await removeSocialConnection(db, ada, target, "google")
    const settings = await getProjectSettings(db, target.id)
    expect(settings.methods).toMatchObject({ password: true, google: false })
    expect(settings.social.google).toBeUndefined()
    expect(settings.configVersion).toBe(version + 1)
    // Removing what is not there changes nothing.
    await removeSocialConnection(db, ada, target, "google")
    expect(await configVersion(target)).toBe(version + 1)
    const actions = (await auditOf(target)).map((e) => e.action)
    expect(actions.filter((a) => a === "project.social_connection_removed")).toHaveLength(1)
  })

  it("saves branding within the rules and audits what changed", async () => {
    const target = await createProject(db, ada, { name: "Brand", environment: "development" })
    const version = await configVersion(target)
    const brand = await saveBranding(db, ada, target, {
      logoUrl: "https://cdn.example.test/logo.png",
      color: "#0F766E",
      theme: "light",
    })
    expect(brand).toEqual({ logoUrl: "https://cdn.example.test/logo.png", color: "#0f766e", theme: "light" })
    const settings = await getProjectSettings(db, target.id)
    expect(settings.brand).toEqual(brand)
    expect(settings.configVersion).toBe(version + 1)

    await expect(
      saveBranding(db, ada, target, { logoUrl: "", color: "#777777", theme: "auto" }),
    ).rejects.toThrow(InputError)
    expect((await getProjectSettings(db, target.id)).brand).toEqual(brand)
    const events = (await auditOf(target)).filter((e) => e.action === "project.branding_updated")
    expect(events.map((e) => e.metadata)).toEqual([brand])
  })
})
