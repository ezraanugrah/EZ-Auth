/**
 * Projects and applications (Roadmap 3.1, 3.3, 3.5) against a real PostgreSQL database and the real tenant
 * runtime: personal teams, access limited to the team's members, client secrets returned once and stored
 * hashed, audit events without secrets, and the redirect URI rules.
 *
 * Needs TEST_DATABASE_URL (a `*_test` database; migrations are applied, nothing is dropped).
 */
import { hashToken, newId } from "@ezauth/crypto"
import { consoleTables, identityDatabase, identityTables } from "@ezauth/db"
import { runMigrations } from "@ezauth/db/migrate"
import { createTenantRuntime, projectLoader } from "@ezauth/tenancy"
import { eq, inArray, like } from "drizzle-orm"
import pg from "pg"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  createApplication,
  createProject,
  getProject,
  InputError,
  listApplications,
  listProjects,
  projectEndpoints,
  redirectUriProblem,
  validateName,
  validatePostLogoutRedirectUris,
  validateRedirectUris,
} from "./projects.ts"

describe("redirect URI rules", () => {
  it("accepts https everywhere and http on loopback hosts for development projects", () => {
    expect(redirectUriProblem("https://app.example.com/api/auth/callback/ezauth", "production")).toBeNull()
    for (const host of ["localhost:3000", "127.0.0.1:3000", "[::1]:3000"]) {
      expect(redirectUriProblem(`http://${host}/cb`, "development")).toBeNull()
      expect(redirectUriProblem(`http://${host}/cb`, "production")).toMatch(/development projects only/)
    }
  })

  it("refuses wildcards, fragments, credentials, other schemes and plain http elsewhere", () => {
    const problems = [
      "https://*.example.com/cb",
      "https://app.example.com/cb#x",
      "https://user:pass@app.example.com/cb",
      "javascript:alert(1)",
      "http://192.168.1.20/cb",
      "http://app.example.com/cb",
      "/relative/path",
    ].map((uri) => redirectUriProblem(uri, "development"))
    expect(problems.every((problem) => typeof problem === "string")).toBe(true)
  })

  it("splits lines, removes duplicates and limits the count", () => {
    expect(
      validateRedirectUris("https://a.test/cb\nhttps://a.test/cb, https://b.test/cb", "production"),
    ).toEqual(["https://a.test/cb", "https://b.test/cb"])
    expect(() => validateRedirectUris("  ", "production")).toThrow(InputError)
    const many = Array.from({ length: 11 }, (_, i) => `https://a.test/${i}`).join("\n")
    expect(() => validateRedirectUris(many, "production")).toThrow("at most 10")
  })

  it("accepts no post-logout redirect URIs, and checks the ones given like redirect URIs", () => {
    expect(validatePostLogoutRedirectUris("", "production")).toEqual([])
    expect(validatePostLogoutRedirectUris(undefined, "production")).toEqual([])
    expect(validatePostLogoutRedirectUris("http://localhost:3000/\n", "development")).toEqual([
      "http://localhost:3000/",
    ])
    expect(() => validatePostLogoutRedirectUris("http://app.example.com/", "production")).toThrow(
      "must use https",
    )
    expect(() => validatePostLogoutRedirectUris("https://app.example.com/*", "production")).toThrow(
      "wildcard",
    )
  })

  it("keeps names on one line and short", () => {
    expect(validateName("  My\r\nApp ", "project")).toBe("My App")
    expect(() => validateName("", "project")).toThrow("Enter a project name.")
    expect(() => validateName("x".repeat(65), "project")).toThrow("at most 64")
  })

  it("builds the issuer and discovery URL on the hosted auth app", () => {
    expect(projectEndpoints("https://auth.example.test/ignored", "p_0123456789abcdef")).toEqual({
      issuer: "https://auth.example.test/p/p_0123456789abcdef",
      discovery: "https://auth.example.test/p/p_0123456789abcdef/.well-known/openid-configuration",
    })
  })
})

const url = process.env.TEST_DATABASE_URL
if (!url && process.env.CI) throw new Error("TEST_DATABASE_URL must be set in CI")

describe.skipIf(!url)("projects in the database", () => {
  const pool = new pg.Pool({ connectionString: url, max: 4 })
  const db = identityDatabase(pool)
  const runtime = createTenantRuntime({
    db,
    authUrl: "https://auth.ezauth.test",
    masterSecret: "test-master-secret-not-used-anywhere-else",
    sendEmail: async () => {},
    loadProject: projectLoader(db),
  })
  const ada = { id: newId(), name: "Ada" }
  const bob = { id: newId(), name: "Bob" }
  const DOMAIN = "projects-test.example"

  beforeAll(async () => {
    await runMigrations(url as string)
    await db.insert(consoleTables.user).values(
      [ada, bob].map((developer) => ({
        id: developer.id,
        name: developer.name,
        email: `${developer.name.toLowerCase()}-${developer.id}@${DOMAIN}`,
        emailVerified: true,
      })),
    )
  })

  afterAll(async () => {
    const teams = await db
      .select({ id: consoleTables.member.organizationId })
      .from(consoleTables.member)
      .where(inArray(consoleTables.member.userId, [ada.id, bob.id]))
    const ids = teams.map((team) => team.id)
    if (ids.length > 0) {
      await db.delete(consoleTables.project).where(inArray(consoleTables.project.organizationId, ids))
      await db.delete(consoleTables.organization).where(inArray(consoleTables.organization.id, ids))
    }
    await db.delete(consoleTables.user).where(like(consoleTables.user.email, `%@${DOMAIN}`))
    await pool.end()
  })

  it("creates a project in the developer's personal team, with settings and an audit event", async () => {
    const created = await createProject(db, ada, { name: "Ada's app", environment: "development" })
    expect(created.ref).toMatch(/^p_[a-f0-9]{16}$/)
    const second = await createProject(db, ada, { name: "Second", environment: "production" })
    expect(second.organizationId).toBe(created.organizationId)

    const [membership] = await db
      .select()
      .from(consoleTables.member)
      .where(eq(consoleTables.member.organizationId, created.organizationId))
    expect(membership).toMatchObject({ userId: ada.id, role: "owner" })
    const [settings] = await db
      .select()
      .from(consoleTables.projectSettings)
      .where(eq(consoleTables.projectSettings.projectId, created.id))
    expect(settings?.methods).toEqual({ password: true })
    const events = await db
      .select()
      .from(consoleTables.auditEvent)
      .where(eq(consoleTables.auditEvent.projectId, created.id))
    expect(events).toMatchObject([{ action: "project.created", actorId: ada.id, target: created.ref }])

    expect((await listProjects(db, ada.id)).map((p) => p.ref)).toEqual([second.ref, created.ref])
    await expect(createProject(db, ada, { name: " ", environment: "development" })).rejects.toThrow(
      InputError,
    )
    await expect(createProject(db, ada, { name: "X", environment: "staging" })).rejects.toThrow(InputError)
  })

  it("never shows a project to a developer outside its team", async () => {
    const created = await createProject(db, ada, { name: "Private", environment: "development" })
    expect(await getProject(db, bob.id, created.ref)).toBeNull()
    expect(await listProjects(db, bob.id)).toEqual([])
    expect((await getProject(db, ada.id, created.ref))?.name).toBe("Private")
  })

  it("registers applications: the secret is returned once, stored hashed and never audited", async () => {
    const target = await createProject(db, ada, { name: "With apps", environment: "development" })
    const other = await createProject(db, ada, { name: "Other", environment: "production" })
    const web = await createApplication({ db, runtime }, ada, target, {
      name: "Web",
      type: "web",
      redirectUris: "http://localhost:3000/api/auth/callback/ezauth",
      postLogoutRedirectUris: "http://localhost:3000/signed-out",
    })
    expect(web.clientSecret).toEqual(expect.any(String))
    const spa = await createApplication({ db, runtime }, ada, target, {
      name: "SPA",
      type: "spa",
      redirectUris: "https://spa.example.test/callback",
    })
    expect(spa.clientSecret).toBeNull()

    const [stored] = await db
      .select({ secret: identityTables.oauthClient.clientSecret })
      .from(identityTables.oauthClient)
      .where(eq(identityTables.oauthClient.clientId, web.clientId))
    expect(stored?.secret).not.toBe(web.clientSecret)
    expect(stored?.secret).toBe(hashToken(web.clientSecret as string))

    const apps = await listApplications(db, target.id)
    expect(apps.map((app) => [app.name, app.type, app.postLogoutRedirectUris])).toEqual([
      ["Web", "web", ["http://localhost:3000/signed-out"]],
      ["SPA", "spa", []],
    ])
    expect(JSON.stringify(apps)).not.toContain(web.clientSecret)
    expect(await listApplications(db, other.id)).toEqual([])

    const events = await db
      .select()
      .from(consoleTables.auditEvent)
      .where(eq(consoleTables.auditEvent.projectId, target.id))
    expect(events.map((event) => event.action).sort()).toEqual([
      "application.created",
      "application.created",
      "project.created",
    ])
    expect(JSON.stringify(events)).not.toContain(web.clientSecret)

    await expect(
      createApplication({ db, runtime }, ada, other, {
        name: "Local",
        type: "web",
        redirectUris: "http://localhost:3000/cb",
      }),
    ).rejects.toThrow("development projects only")
  })
})
