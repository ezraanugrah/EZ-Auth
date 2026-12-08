import { AuthCard, Button } from "@ezauth/ui"
import type { Metadata } from "next"
import { hostedProject, projectSession } from "../../../../../lib/hosted"
import { pagePath } from "../../../../../lib/oauth-request"
import { ProjectLogo } from "../project-logo"

export const metadata: Metadata = { title: "Sign out" }

type Props = { params: Promise<{ ref: string }> }

/**
 * RP-initiated logout that needs the user's say (Roadmap 4.5): the application sent no usable
 * `id_token_hint`, or one for another session. The provider keeps what was asked in a signed cookie that only
 * its confirmation route reads; this form posts there, and the provider ends the session and sends the user
 * back to the application, or to `signed-out`. A plain form, so it works before any script loads.
 */
export default async function ConfirmSignOutPage({ params }: Props) {
  const { ref } = await params
  const tenant = await hostedProject(ref)
  const session = await projectSession(tenant)
  const project = tenant.project.name
  return (
    <AuthCard
      title={session ? `Sign out of ${project}?` : `You're signed out of ${project}`}
      description={session ? `You're signed in as ${session.user.email}.` : "Continue to go back to the app."}
      logo={<ProjectLogo project={tenant.project} />}
      footer={session ? "If you didn't mean to sign out, close this page." : undefined}
    >
      <form method="post" action={pagePath(ref, "oauth2/end-session/confirm")} className="grid">
        <Button type="submit" name="action" value="confirm">
          {session ? "Sign out" : "Continue"}
        </Button>
      </form>
    </AuthCard>
  )
}
