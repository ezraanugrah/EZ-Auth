/**
 * The hosted auth app's entry point for project routes (`/p/<ref>/…`): resolves the project's instance and
 * hands it the request.
 */
import { PROJECT_REF } from "./load-project.ts"
import type { ProjectAuth, TenantRuntime } from "./project-auth.ts"

/**
 * Better Auth paths never served over HTTP. `/oauth2/register` is used only in process, with the runtime's
 * initial access token (ADR 002); refusing it here keeps it closed even if that token handling changed.
 */
const BLOCKED_PATHS = new Set(["/oauth2/register"])

const notFound = () =>
  Response.json({ error: "not_found" }, { status: 404, headers: { "cache-control": "no-store" } })

/** Instances that have answered a request in this process (to tell a fresh build from a cached one). */
const served = new WeakSet<ProjectAuth>()

/** The path after `/p/<ref>`, normalised for comparison, or null when it cannot be decoded. */
function projectPath(url: URL, ref: string): string | null {
  try {
    const rest = decodeURIComponent(url.pathname).slice(`/p/${ref}`.length)
    return (
      rest
        .replace(/\/{2,}/g, "/")
        .replace(/\/$/, "")
        .toLowerCase() || "/"
    )
  } catch {
    return null
  }
}

/**
 * Answers a request for project `ref`. Unknown projects and blocked paths get 404. The response carries a
 * `Server-Timing` header: how long resolving the instance took (`build` the first time in a process,
 * `cache` afterwards) and how long Better Auth took.
 */
export async function handleProjectRequest(runtime: TenantRuntime, request: Request, ref: string) {
  if (!PROJECT_REF.test(ref)) return notFound()
  const path = projectPath(new URL(request.url), ref)
  if (path === null || BLOCKED_PATHS.has(path)) return notFound()

  const started = performance.now()
  const tenant = await runtime.projectAuth(ref)
  const resolved = performance.now()
  if (!tenant) return notFound()
  const fresh = !served.has(tenant)
  served.add(tenant)

  const response = await tenant.auth.handler(request)
  const finished = performance.now()
  const timed = new Response(response.body, response)
  timed.headers.append(
    "server-timing",
    `tenant;desc="${fresh ? "build" : "cache"}";dur=${(resolved - started).toFixed(1)}, auth;dur=${(finished - resolved).toFixed(1)}`,
  )
  return timed
}
