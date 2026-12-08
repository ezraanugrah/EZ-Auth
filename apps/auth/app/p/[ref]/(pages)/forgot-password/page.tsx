import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { hostedProject } from "../../../../../lib/hosted"
import { pagePath, safeReturnTo, toSearchParams } from "../../../../../lib/oauth-request"
import { ProjectLogo } from "../project-logo"
import { ForgotPasswordForm } from "./forgot-password-form"

export const metadata: Metadata = { title: "Reset your password" }

type Props = {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function ForgotPasswordPage({ params, searchParams }: Props) {
  const { ref } = await params
  const query = toSearchParams(await searchParams)
  const tenant = await hostedProject(ref)
  const returnTo = safeReturnTo(ref, query.get("return_to"))
  if (!tenant.project.methods.password) redirect(returnTo ?? pagePath(ref, "sign-in"))
  return (
    <ForgotPasswordForm
      projectRef={ref}
      logo={<ProjectLogo project={tenant.project} />}
      returnTo={returnTo}
      development={process.env.NODE_ENV !== "production"}
    />
  )
}
