/**
 * Projects and their applications (Roadmap 3.1, 3.3, 3.5). Every read and write is limited to projects of
 * teams the developer belongs to; applications are read from `identity.oauth_client` by project only.
 *
 * Teams (Roadmap 2.2) come later: until then every developer gets a personal team, created with their
 * first project, in which they are the owner.
 */
import { newId } from "@ezauth/crypto"
import { consoleTables, type IdentityDatabase, identityTables } from "@ezauth/db"
import type { TenantRuntime } from "@ezauth/tenancy"
import { and, asc, desc, eq, isNull } from "drizzle-orm"

const { organization, member, project, projectSettings, auditEvent } = consoleTables
const { oauthClient } = identityTables

export type Environment = "development" | "production"
export type ApplicationType = "web" | "spa"

export interface Developer {
  id: string
  name: string
}

export interface ProjectSummary {
  id: string
  ref: string
  name: string
  environment: Environment
  organizationId: string
  createdAt: Date
}

export interface ApplicationSummary {
  clientId: string
  name: string
  type: ApplicationType
  redirectUris: string[]
  /** Where the application may send users after signing them out (RP-initiated logout). */
  postLogoutRedirectUris: string[]
  createdAt: Date | null
}

/** A mistake in what the developer entered; the message is shown next to the form. */
export class InputError extends Error {
  override name = "InputError"
}

const MAX_NAME = 64
const MAX_REDIRECT_URIS = 10
const MAX_URI_LENGTH = 2000
// Loopback hosts: development projects accept http on these (the tenant runtime's allowInsecureRedirectUri).
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])

/** A project or application name: 1–64 characters on one line. */
export function validateName(raw: unknown, what: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: names must not contain control characters.
  const name = typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]+/g, " ").trim() : ""
  if (!name) throw new InputError(`Enter a ${what} name.`)
  if (name.length > MAX_NAME) throw new InputError(`Use at most ${MAX_NAME} characters for the ${what} name.`)
  return name
}

export function validateEnvironment(raw: unknown): Environment {
  if (raw === "development" || raw === "production") return raw
  throw new InputError("Choose development or production.")
}

/**
 * Why a redirect URI is refused, or null when it is accepted (Architecture §5: exact match, no wildcards).
 * HTTPS only, except http on loopback hosts (localhost, 127.0.0.1, [::1]) on development projects.
 */
export function redirectUriProblem(uri: string, environment: Environment): string | null {
  if (uri.length > MAX_URI_LENGTH) return "is too long"
  if (uri.includes("*")) return "contains a wildcard"
  let url: URL
  try {
    url = new URL(uri)
  } catch {
    return "is not a full URL"
  }
  if (url.hash || uri.includes("#")) return "has a fragment (#)"
  if (url.username || url.password) return "contains a user name or password"
  if (url.protocol === "https:") return null
  if (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname)) {
    return environment === "development"
      ? null
      : "uses http, allowed for localhost on development projects only"
  }
  return "must use https"
}

/** One URI per line (or separated by spaces or commas), each checked, duplicates removed, at most 10. */
function validateUris(raw: unknown, environment: Environment, what: string): string[] {
  const uris = [
    ...new Set(
      (typeof raw === "string" ? raw : "")
        .split(/[\s,]+/)
        .map((uri) => uri.trim())
        .filter(Boolean),
    ),
  ]
  if (uris.length > MAX_REDIRECT_URIS) throw new InputError(`Enter at most ${MAX_REDIRECT_URIS} ${what}.`)
  for (const uri of uris) {
    const problem = redirectUriProblem(uri, environment)
    if (problem) throw new InputError(`${uri} ${problem}.`)
  }
  return uris
}

/** The application's redirect URIs: at least one (see `validateUris`). */
export function validateRedirectUris(raw: unknown, environment: Environment): string[] {
  const uris = validateUris(raw, environment, "redirect URIs")
  if (uris.length === 0) throw new InputError("Enter at least one redirect URI.")
  return uris
}

/**
 * Where the application may send users after RP-initiated logout (`post_logout_redirect_uri`): optional,
 * checked like redirect URIs.
 */
export function validatePostLogoutRedirectUris(raw: unknown, environment: Environment): string[] {
  return validateUris(raw, environment, "post-logout redirect URIs")
}

export function validateApplicationType(raw: unknown): ApplicationType {
  if (raw === "web" || raw === "spa") return raw
  throw new InputError("Choose the type of application.")
}

/** Public, immutable project reference: "p_" + 16 lowercase hex characters (`console.project_ref_check`). */
export function newProjectRef(): string {
  return `p_${newId().replaceAll("-", "").slice(-16)}`
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "project"
  )
}

/** The project's OIDC issuer and discovery document on the hosted auth app. */
export function projectEndpoints(authUrl: string, ref: string) {
  const issuer = `${new URL(authUrl).origin}/p/${ref}`
  return { issuer, discovery: `${issuer}/.well-known/openid-configuration` }
}

/** The developer's personal team (until Roadmap 2.2): found, or created with them as owner. */
async function personalTeam(tx: IdentityDatabase, developer: Developer): Promise<string> {
  const slug = `personal-${developer.id.replaceAll("-", "").toLowerCase()}`
  const [found] = await tx
    .select({ id: organization.id })
    .from(organization)
    .innerJoin(member, and(eq(member.organizationId, organization.id), eq(member.userId, developer.id)))
    .where(eq(organization.slug, slug))
    .limit(1)
  if (found) return found.id
  const id = `org_${newId()}`
  await tx.insert(organization).values({ id, name: "Personal", slug })
  await tx.insert(member).values({ id: newId(), organizationId: id, userId: developer.id, role: "owner" })
  return id
}

const projectColumns = {
  id: project.id,
  ref: project.ref,
  name: project.name,
  environment: project.environment,
  organizationId: project.organizationId,
  createdAt: project.createdAt,
}

/** Live projects of every team the developer belongs to, newest first. */
export async function listProjects(db: IdentityDatabase, developerId: string): Promise<ProjectSummary[]> {
  const rows = await db
    .select(projectColumns)
    .from(project)
    .innerJoin(member, and(eq(member.organizationId, project.organizationId), eq(member.userId, developerId)))
    .where(isNull(project.deletedAt))
    .orderBy(desc(project.createdAt))
  return rows as ProjectSummary[]
}

/** One live project, or null when it does not exist or the developer is not in its team. */
export async function getProject(
  db: IdentityDatabase,
  developerId: string,
  ref: string,
): Promise<ProjectSummary | null> {
  const [row] = await db
    .select(projectColumns)
    .from(project)
    .innerJoin(member, and(eq(member.organizationId, project.organizationId), eq(member.userId, developerId)))
    .where(and(eq(project.ref, ref), isNull(project.deletedAt)))
    .limit(1)
  return (row as ProjectSummary | undefined) ?? null
}

export async function createProject(
  db: IdentityDatabase,
  developer: Developer,
  input: { name: unknown; environment: unknown },
): Promise<ProjectSummary> {
  const name = validateName(input.name, "project")
  const environment = validateEnvironment(input.environment)
  return db.transaction(async (tx) => {
    const organizationId = await personalTeam(tx, developer)
    const ref = newProjectRef()
    const [created] = await tx
      .insert(project)
      .values({ ref, organizationId, name, environment, slug: `${slugify(name)}-${ref.slice(-6)}` })
      .returning(projectColumns)
    if (!created) throw new Error("The project was not created")
    await tx.insert(projectSettings).values({ projectId: created.id, methods: { password: true } })
    await tx.insert(auditEvent).values({
      organizationId,
      projectId: created.id,
      actorType: "developer",
      actorId: developer.id,
      action: "project.created",
      target: ref,
      metadata: { name, environment },
    })
    return created as ProjectSummary
  })
}

/** The project's applications (OAuth clients), oldest first. Never returns secrets. */
export async function listApplications(
  db: IdentityDatabase,
  projectId: string,
): Promise<ApplicationSummary[]> {
  const rows = await db
    .select({
      clientId: oauthClient.clientId,
      name: oauthClient.name,
      redirectUris: oauthClient.redirectUris,
      postLogoutRedirectUris: oauthClient.postLogoutRedirectUris,
      method: oauthClient.tokenEndpointAuthMethod,
      createdAt: oauthClient.createdAt,
    })
    .from(oauthClient)
    .where(eq(oauthClient.projectId, projectId))
    .orderBy(asc(oauthClient.createdAt))
  return rows.map((row) => ({
    clientId: row.clientId,
    name: row.name ?? row.clientId,
    type: row.method === "none" ? "spa" : "web",
    redirectUris: row.redirectUris,
    postLogoutRedirectUris: row.postLogoutRedirectUris ?? [],
    createdAt: row.createdAt,
  }))
}

/**
 * Registers an application in the project through the tenant runtime (`createOAuthClient`). The client
 * secret of a web application is returned here once and stored only as a hash.
 */
export async function createApplication(
  deps: { db: IdentityDatabase; runtime: TenantRuntime },
  developer: Developer,
  target: ProjectSummary,
  input: { name: unknown; type: unknown; redirectUris: unknown; postLogoutRedirectUris?: unknown },
): Promise<{ clientId: string; clientSecret: string | null }> {
  const name = validateName(input.name, "application")
  const type = validateApplicationType(input.type)
  const redirectUris = validateRedirectUris(input.redirectUris, target.environment)
  const postLogoutRedirectUris = validatePostLogoutRedirectUris(
    input.postLogoutRedirectUris,
    target.environment,
  )
  const projectAuth = await deps.runtime.projectAuth(target.ref)
  if (!projectAuth) throw new Error("The project could not be loaded")
  const client = await projectAuth
    .createOAuthClient({
      client_name: name,
      redirect_uris: redirectUris,
      ...(postLogoutRedirectUris.length > 0 ? { post_logout_redirect_uris: postLogoutRedirectUris } : {}),
      token_endpoint_auth_method: type === "spa" ? "none" : "client_secret_basic",
      grant_types: ["authorization_code", "refresh_token"],
    })
    .catch((error: unknown) => {
      // The provider's own checks (RFC 7591 errors) are problems with what the developer entered: show them.
      const { statusCode, body } = (error ?? {}) as {
        statusCode?: number
        body?: { error_description?: unknown }
      }
      if (statusCode === 400 && typeof body?.error_description === "string") {
        throw new InputError(body.error_description)
      }
      throw error
    })
  await deps.db.insert(auditEvent).values({
    organizationId: target.organizationId,
    projectId: target.id,
    actorType: "developer",
    actorId: developer.id,
    action: "application.created",
    target: client.client_id,
    metadata: { name, type, redirectUris, postLogoutRedirectUris },
  })
  return { clientId: client.client_id, clientSecret: client.client_secret ?? null }
}
