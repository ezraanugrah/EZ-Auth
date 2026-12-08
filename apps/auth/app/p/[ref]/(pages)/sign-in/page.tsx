import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { hostedProject, projectSession } from "../../../../../lib/hosted"
import {
  authorizePath,
  isSignedRequest,
  returnToParams,
  safeReturnTo,
  toSearchParams,
  withReturnTo,
} from "../../../../../lib/oauth-request"
import { ProjectLogo } from "../project-logo"
import { SignInForm } from "./sign-in-form"

export const metadata: Metadata = { title: "Sign in" }

type Props = {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/**
 * Where the provider sends an authorization request without a session (`loginPage`), with the request
 * signed. A failed GitHub or Google sign-in comes back here with `return_to` and the error instead. Opened
 * directly, it signs the visitor in to the project's hosted session only.
 */
export default async function SignInPage({ params, searchParams }: Props) {
  const { ref } = await params
  const query = toSearchParams(await searchParams)
  const tenant = await hostedProject(ref)
  const signed = isSignedRequest(query)
  const returnTo = signed ? authorizePath(ref, query) : safeReturnTo(ref, query.get("return_to"))
  // Already signed in: continue to the application, or to the signed-in page without one.
  if (!signed && (await projectSession(tenant))) redirect(withReturnTo(ref, "signed-in", returnTo))
  const { project } = tenant
  return (
    <SignInForm
      projectRef={ref}
      projectName={project.name}
      application={
        returnTo ? await tenant.applicationName(returnToParams(returnTo).get("client_id") ?? "") : null
      }
      logo={<ProjectLogo project={project} />}
      passwordEnabled={project.methods.password}
      magicLinkEnabled={project.methods.magicLink}
      socialProviders={tenant.socialProviders}
      returnTo={returnTo}
      initialError={query.get("error")}
      development={process.env.NODE_ENV !== "production"}
    />
  )
}
