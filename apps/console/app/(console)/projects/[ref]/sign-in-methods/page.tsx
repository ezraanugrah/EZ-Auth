import { Alert } from "@ezauth/ui"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getProjectSettings, socialCallbackUrl } from "../../../../../lib/project-settings"
import { getProject } from "../../../../../lib/projects"
import { consoleData, projectsConfigured, requireSession, secretBox } from "../../../../../lib/server"
import { SOCIAL_PROVIDERS } from "../../../../../lib/sign-in-settings"
import { ProjectsNotConfigured } from "../../not-configured"
import { ProjectHeader } from "../project-header"
import { MethodsForm } from "./methods-form"
import { SocialConnectionForm } from "./social-connection-form"

export const metadata: Metadata = { title: "Sign-in methods" }

const savedOn = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })

/** Which sign-in methods the project's hosted pages offer, and its GitHub and Google OAuth apps (3.2). */
export default async function SignInMethodsPage({ params }: { params: Promise<{ ref: string }> }) {
  const { user } = await requireSession()
  if (!projectsConfigured()) return <ProjectsNotConfigured />
  const { ref } = await params
  const data = consoleData()
  const project = await getProject(data.db, user.id, ref)
  if (!project) notFound()
  const settings = await getProjectSettings(data.db, project.id)
  const socialReady = secretBox() !== null

  return (
    <>
      <ProjectHeader project={project} current="sign-in-methods" />

      <section aria-labelledby="methods" className="grid gap-4">
        <div className="grid gap-1">
          <h2 id="methods" className="text-lg font-semibold">
            Sign-in methods
          </h2>
          <p className="text-sm text-text-muted">What your users can sign in with on the hosted pages.</p>
        </div>
        <MethodsForm
          projectRef={project.ref}
          methods={settings.methods}
          connected={{ github: Boolean(settings.social.github), google: Boolean(settings.social.google) }}
          version={settings.configVersion}
        />
      </section>

      <section aria-labelledby="social" className="grid gap-4">
        <div className="grid gap-1">
          <h2 id="social" className="text-lg font-semibold">
            Social connections
          </h2>
          <p className="text-sm text-text-muted">
            Your own OAuth apps, so the consent screens show your name. Client secrets are encrypted and never
            shown again.
          </p>
        </div>
        {socialReady ? null : (
          <Alert variant="warning" title="Social connections are not set up on this deployment">
            Saving GitHub or Google credentials needs EZAUTH_ENCRYPTION_KEYS. The other settings work.
          </Alert>
        )}
        <div className="grid gap-4 xl:grid-cols-2">
          {SOCIAL_PROVIDERS.map((provider) => {
            const connection = settings.social[provider]
            return (
              <SocialConnectionForm
                key={provider}
                projectRef={project.ref}
                provider={provider}
                connection={
                  connection
                    ? { clientId: connection.clientId, savedOn: savedOn.format(connection.updatedAt) }
                    : null
                }
                callbackUrl={socialCallbackUrl(data.authUrl, project.ref, provider)}
                ready={socialReady}
                version={settings.configVersion}
              />
            )
          })}
        </div>
      </section>
    </>
  )
}
