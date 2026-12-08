/**
 * Server side of the hosted pages: the project behind `/p/<ref>`, and the visitor's session in it. Unknown
 * and deleted projects answer 404.
 */
import type { ProjectAuth } from "@ezauth/tenancy"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { cache } from "react"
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
