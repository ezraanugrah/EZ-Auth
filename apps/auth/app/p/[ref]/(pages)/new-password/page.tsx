import { Alert, AuthCard, authErrorMessage, Button } from "@ezauth/ui"
import type { Metadata } from "next"
import { hostedProject } from "../../../../../lib/hosted"
import { safeReturnTo, toSearchParams, withReturnTo } from "../../../../../lib/oauth-request"
import { ProjectLogo } from "../project-logo"
import { NewPasswordForm } from "./new-password-form"

export const metadata: Metadata = { title: "Choose a new password" }

type Props = {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/** The reset link's target: the provider checked the link and added `token`, or `error`. */
export default async function NewPasswordPage({ params, searchParams }: Props) {
  const { ref } = await params
  const query = toSearchParams(await searchParams)
  const tenant = await hostedProject(ref)
  const returnTo = safeReturnTo(ref, query.get("return_to"))
  const token = query.get("token")
  const logo = <ProjectLogo project={tenant.project} />
  if (!token || query.get("error")) {
    return (
      <AuthCard title="This link does not work" logo={logo}>
        <Alert variant="danger" title={authErrorMessage("INVALID_TOKEN") ?? ""} />
        <Button asChild>
          <a href={withReturnTo(ref, "forgot-password", returnTo)}>Ask for a new link</a>
        </Button>
      </AuthCard>
    )
  }
  return <NewPasswordForm projectRef={ref} token={token} logo={logo} returnTo={returnTo} />
}
