import { AuthCard } from "@ezauth/ui"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { hostedProject, projectSession } from "../../../../../lib/hosted"
import { pagePath } from "../../../../../lib/oauth-request"
import { ProjectLogo } from "../project-logo"
import { SignOutButton } from "./sign-out-button"

export const metadata: Metadata = { title: "Signed in" }

type Props = { params: Promise<{ ref: string }> }

/** After signing in without an application to return to. */
export default async function SignedInPage({ params }: Props) {
  const { ref } = await params
  const tenant = await hostedProject(ref)
  const session = await projectSession(tenant)
  if (!session) redirect(pagePath(ref, "sign-in"))
  return (
    <AuthCard
      title={`You're signed in to ${tenant.project.name}`}
      description={`as ${session.user.email}`}
      logo={<ProjectLogo project={tenant.project} />}
    >
      <p className="text-center text-sm text-text-muted">
        You can close this page, or go back to the app you came from.
      </p>
      <SignOutButton projectRef={ref} />
    </AuthCard>
  )
}
