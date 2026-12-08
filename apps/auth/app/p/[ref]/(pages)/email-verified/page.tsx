import { Alert, AuthCard, authErrorMessage, Button } from "@ezauth/ui"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { hostedProject, projectSession } from "../../../../../lib/hosted"
import {
  authorizePath,
  pagePath,
  returnToParams,
  safeReturnTo,
  toSearchParams,
} from "../../../../../lib/oauth-request"
import { ProjectLogo } from "../project-logo"

export const metadata: Metadata = { title: "Email verified" }

/** A session at most this old was created by the verification link that led here. */
const FRESH_SESSION_MS = 60_000

type Props = {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/**
 * The verification link's target. The provider verified the email and signed the user in (or added
 * `error`). With an application, the user goes back to it through its authorization request.
 */
export default async function EmailVerifiedPage({ params, searchParams }: Props) {
  const { ref } = await params
  const query = toSearchParams(await searchParams)
  const tenant = await hostedProject(ref)
  const returnTo = safeReturnTo(ref, query.get("return_to"))
  const signIn = returnTo ?? pagePath(ref, "sign-in")
  const logo = <ProjectLogo project={tenant.project} />

  const error = query.get("error")
  if (error) {
    return (
      <AuthCard title="This link does not work" logo={logo}>
        <Alert variant="danger" title={authErrorMessage(error) ?? ""}>
          Sign in to get a new link.
        </Alert>
        <Button asChild>
          <a href={signIn}>Sign in</a>
        </Button>
      </AuthCard>
    )
  }

  const session = await projectSession(tenant)
  if (returnTo && session) {
    // Only a session the link has just created counts as a fresh sign-in (prompt=login, max_age).
    const fresh = Date.now() - new Date(session.session.createdAt).getTime() < FRESH_SESSION_MS
    redirect(fresh ? authorizePath(ref, returnToParams(returnTo), { freshSession: true }) : returnTo)
  }

  return (
    <AuthCard
      title="Email verified"
      description={session ? `You're signed in to ${tenant.project.name}.` : undefined}
      logo={logo}
    >
      {session ? (
        <p className="text-center text-sm text-text-muted">You can close this page.</p>
      ) : (
        <Button asChild>
          <a href={signIn}>Sign in</a>
        </Button>
      )}
    </AuthCard>
  )
}
