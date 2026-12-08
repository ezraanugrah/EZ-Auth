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

/** The provider's RP-initiated logout routes, whose plain HTML pages become the project's hosted pages. */
const LOGOUT_PATHS = new Set(["/oauth2/end-session", "/oauth2/end-session/confirm"])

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
 * RP-initiated logout answers a browser with small unbranded HTML pages: "confirm logout", "logged out" and
 * "logout error". The provider still decides everything; this only sends the browser on to the project's
 * hosted page for that outcome (`confirm-sign-out`, `signed-out`), keeping every cookie the provider set:
 * the ended session's removal and the signed confirmation state, which only the confirmation route reads.
 * The pages are recognised by the provider's `data-oidc-logout-*` markers; `tenant.test.ts` fails if an
 * upgrade changes them. Any other response is returned as it is.
 */
async function brandedLogoutPage(response: Response, ref: string): Promise<Response> {
  if (!response.headers.get("content-type")?.startsWith("text/html")) return response
  const html = await response.clone().text()
  let page: string
  if (html.includes("data-oidc-logout-confirmation")) page = "confirm-sign-out"
  else if (html.includes('data-oidc-logout-state="logged-out"'))
    page = html.includes("redirect was not registered") ? "signed-out?unregistered=1" : "signed-out"
  else if (html.includes('data-oidc-logout-state="error"'))
    page = `signed-out?error=${html.includes("invalid or expired") ? "expired" : "invalid"}`
  else return response
  const headers = new Headers({ location: `/p/${ref}/${page}`, "cache-control": "no-store" })
  for (const cookie of response.headers.getSetCookie()) headers.append("set-cookie", cookie)
  return new Response(null, { status: 303, headers })
}

/**
 * Answers a request for project `ref`. Unknown projects and blocked paths get 404; the provider's logout
 * pages become hosted pages (`brandedLogoutPage`). The response carries a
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

  let response = await tenant.auth.handler(request)
  if (LOGOUT_PATHS.has(path)) response = await brandedLogoutPage(response, ref)
  const finished = performance.now()
  const timed = new Response(response.body, response)
  timed.headers.append(
    "server-timing",
    `tenant;desc="${fresh ? "build" : "cache"}";dur=${(resolved - started).toFixed(1)}, auth;dur=${(finished - resolved).toFixed(1)}`,
  )
  return timed
}
