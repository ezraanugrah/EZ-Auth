import { AuthCard, Button } from "@ezauth/ui"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { continueToApplication, hostedProject, projectSession } from "../../../../../lib/hosted"
import { pagePath, safeReturnTo, toSearchParams } from "../../../../../lib/oauth-request"
import { LinkError } from "../link-error"
import { ProjectLogo } from "../project-logo"

export const metadata: Metadata = { title: "Email verified" }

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
  if (error) return <LinkError error={error} logo={logo} signIn={signIn} />

  const session = await projectSession(tenant)
  if (returnTo && session) redirect(continueToApplication(ref, returnTo, session))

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
