import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { hostedProject } from "../../../../../lib/hosted"
import { pagePath, returnToParams, safeReturnTo, toSearchParams } from "../../../../../lib/oauth-request"
import { ProjectLogo } from "../project-logo"
import { SignUpForm } from "./sign-up-form"

export const metadata: Metadata = { title: "Sign up" }

type Props = {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function SignUpPage({ params, searchParams }: Props) {
  const { ref } = await params
  const query = toSearchParams(await searchParams)
  const tenant = await hostedProject(ref)
  const returnTo = safeReturnTo(ref, query.get("return_to"))
  // Accounts are created with a password here; without password sign-in there is nothing to fill in.
  if (!tenant.project.methods.password) redirect(returnTo ?? pagePath(ref, "sign-in"))
  const application = returnTo
    ? await tenant.applicationName(returnToParams(returnTo).get("client_id") ?? "")
    : null
  return (
    <SignUpForm
      projectRef={ref}
      projectName={tenant.project.name}
      application={application}
      logo={<ProjectLogo project={tenant.project} />}
      socialProviders={tenant.socialProviders}
      returnTo={returnTo}
      development={process.env.NODE_ENV !== "production"}
    />
  )
}
