import { Alert, AuthCard, Button } from "@ezauth/ui"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { hostedProject, projectSession } from "../../../../../lib/hosted"
import { pagePath, toSearchParams } from "../../../../../lib/oauth-request"
import { ProjectLogo } from "../project-logo"
import { SignOutButton } from "../signed-in/sign-out-button"

export const metadata: Metadata = { title: "Signed out" }

type Props = {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/** Why the provider refused a sign-out request (`error`, set by the tenancy package's `brandedLogoutPage`). */
const REFUSED = {
  expired: "This sign-out request has expired. Go back to the app and sign out again.",
  invalid: "The app's request to sign you out could not be accepted.",
} as const

/**
 * Where RP-initiated logout ends when the application has no registered post-logout redirect URI to send
 * the user back to (Roadmap 4.5), and where a refused request is explained. A visitor who is still signed in
 * and was not refused goes to `signed-in`.
 */
export default async function SignedOutPage({ params, searchParams }: Props) {
  const { ref } = await params
  const query = toSearchParams(await searchParams)
  const tenant = await hostedProject(ref)
  const session = await projectSession(tenant)
  const project = tenant.project.name
  const logo = <ProjectLogo project={tenant.project} />
  const error = query.get("error")

  if (error === "expired" || error === "invalid") {
    return (
      <AuthCard title="You were not signed out" logo={logo}>
        <Alert variant="danger">{REFUSED[error]}</Alert>
        {session ? (
          <>
            <p className="text-center text-sm text-text-muted">
              You're still signed in to {project} as {session.user.email}.
            </p>
            <SignOutButton projectRef={ref} />
          </>
        ) : (
          <p className="text-center text-sm text-text-muted">You're not signed in to {project}.</p>
        )}
      </AuthCard>
    )
  }

  if (session) redirect(pagePath(ref, "signed-in"))
  return (
    <AuthCard title={`You're signed out of ${project}`} description="You can close this page." logo={logo}>
      {query.get("unregistered") ? (
        <Alert variant="warning">
          The app asked to send you to an address it has not registered, so you stay on this page.
        </Alert>
      ) : null}
      <Button asChild variant="secondary">
        <a href={pagePath(ref, "sign-in")}>Sign in again</a>
      </Button>
    </AuthCard>
  )
}
