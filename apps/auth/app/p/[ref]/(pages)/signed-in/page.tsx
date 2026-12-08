import { AuthCard } from "@ezauth/ui"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { continueToApplication, hostedProject, projectSession } from "../../../../../lib/hosted"
import { pagePath, safeReturnTo, toSearchParams } from "../../../../../lib/oauth-request"
import { LinkError } from "../link-error"
import { ProjectLogo } from "../project-logo"
import { SignOutButton } from "./sign-out-button"

export const metadata: Metadata = { title: "Signed in" }

type Props = {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/**
 * After a sign-in that did not continue the application's request by itself: an emailed sign-in link, or
 * GitHub or Google from a page without a signed request. With `return_to` the user goes on to the
 * application; without it, this page says who is signed in. A sign-in link that does not work lands here
 * with `error`.
 */
export default async function SignedInPage({ params, searchParams }: Props) {
  const { ref } = await params
  const query = toSearchParams(await searchParams)
  const tenant = await hostedProject(ref)
  const returnTo = safeReturnTo(ref, query.get("return_to"))
  const logo = <ProjectLogo project={tenant.project} />
  const error = query.get("error")
  if (error) return <LinkError error={error} logo={logo} signIn={returnTo ?? pagePath(ref, "sign-in")} />

  const session = await projectSession(tenant)
  if (!session) redirect(returnTo ?? pagePath(ref, "sign-in"))
  if (returnTo) redirect(continueToApplication(ref, returnTo, session))
  return (
    <AuthCard
      title={`You're signed in to ${tenant.project.name}`}
      description={`as ${session.user.email}`}
      logo={logo}
    >
      <p className="text-center text-sm text-text-muted">
        You can close this page, or go back to the app you came from.
      </p>
      <SignOutButton projectRef={ref} />
    </AuthCard>
  )
}
