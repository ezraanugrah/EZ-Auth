import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { hostedProject, projectSession } from "../../../../../lib/hosted"
import { authorizePath, isSignedRequest, toSearchParams } from "../../../../../lib/oauth-request"
import { ProjectLogo } from "../project-logo"
import { ConsentForm } from "./consent-form"

export const metadata: Metadata = { title: "Allow access" }

type Props = {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/**
 * Where the provider asks the user to allow an application (`consentPage`). The project's own applications
 * skip it unless they ask with `prompt=consent` (Roadmap 4.1).
 */
export default async function ConsentPage({ params, searchParams }: Props) {
  const { ref } = await params
  const query = toSearchParams(await searchParams)
  if (!isSignedRequest(query)) notFound()
  const tenant = await hostedProject(ref)
  const session = await projectSession(tenant)
  // Signed out since: the provider shows the sign-in page first.
  if (!session) redirect(authorizePath(ref, query))
  const application = (await tenant.applicationName(query.get("client_id") ?? "")) ?? "This application"
  return (
    <ConsentForm
      projectRef={ref}
      application={application}
      email={session.user.email}
      scopes={(query.get("scope") ?? "").split(" ").filter(Boolean)}
      logo={<ProjectLogo project={tenant.project} />}
    />
  )
}
