/**
 * Server side of the hosted pages: the project behind `/p/<ref>`, and the visitor's session in it. Unknown
 * and deleted projects answer 404.
 */
import type { ProjectAuth } from "@ezauth/tenancy"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { cache } from "react"
import { authorizePath, returnToParams } from "./oauth-request"
import { tenantRuntime } from "./tenant-runtime"

/** The project's auth instance, once per request (the layout and the page share it). */
export const hostedProject = cache(async (ref: string): Promise<ProjectAuth> => {
  const tenant = await tenantRuntime().projectAuth(ref)
  if (!tenant) notFound()
  return tenant
})

/** The visitor's session in the project (its cookie is scoped to `/p/<ref>`), or null. */
export async function projectSession(tenant: ProjectAuth) {
  return tenant.auth.api.getSession({ headers: await headers() })
}

/** A session at most this old was created by the step that led to the page (a link, GitHub, Google). */
const FRESH_SESSION_MS = 60_000

/**
 * Where a signed-in user continues to their application: its authorization request again. Only a session
 * created just now counts as a fresh sign-in, which satisfies `prompt=login` and `max_age`.
 */
export function continueToApplication(
  ref: string,
  returnTo: string,
  session: { session: { createdAt: Date } },
) {
  const fresh = Date.now() - new Date(session.session.createdAt).getTime() < FRESH_SESSION_MS
  return fresh ? authorizePath(ref, returnToParams(returnTo), { freshSession: true }) : returnTo
}
