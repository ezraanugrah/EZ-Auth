import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { hostedProject, projectSession } from "../../../../../lib/hosted"
import { authorizePath, isSignedRequest, pagePath, toSearchParams } from "../../../../../lib/oauth-request"
import { ProjectLogo } from "../project-logo"
import { SignInForm } from "./sign-in-form"

export const metadata: Metadata = { title: "Sign in" }

type Props = {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/**
 * Where the provider sends an authorization request without a session (`loginPage`), with the request
 * signed. Opened directly, it signs the visitor in to the project's hosted session only.
 */
export default async function SignInPage({ params, searchParams }: Props) {
  const { ref } = await params
  const query = toSearchParams(await searchParams)
  const tenant = await hostedProject(ref)
  const signed = isSignedRequest(query)
  // Without an application to return to, a signed-in visitor has nothing to do here.
  if (!signed && (await projectSession(tenant))) redirect(pagePath(ref, "signed-in"))
  const { project } = tenant
  return (
    <SignInForm
      projectRef={ref}
      projectName={project.name}
      application={signed ? await tenant.applicationName(query.get("client_id") ?? "") : null}
      logo={<ProjectLogo project={project} />}
      passwordEnabled={project.methods.password}
      returnTo={signed ? authorizePath(ref, query) : null}
      initialError={query.get("error")}
    />
  )
}
