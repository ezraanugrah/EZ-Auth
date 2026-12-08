import { Badge, Button, Card, CodeBlock, CopyField, EmptyState } from "@ezauth/ui"
import { AppWindow, Plus } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getProject, listApplications, projectEndpoints } from "../../../../lib/projects"
import { consoleData, projectsConfigured, requireSession } from "../../../../lib/server"
import { authJsSnippet, envSnippet } from "../../../../lib/snippets"
import { ProjectsNotConfigured } from "../not-configured"
import { ProjectHeader } from "./project-header"

export const metadata: Metadata = { title: "Project setup" }

/** The project's setup page (Roadmap 3.5): endpoints, applications and copy-ready configuration. */
export default async function ProjectPage({ params }: { params: Promise<{ ref: string }> }) {
  const { user } = await requireSession()
  if (!projectsConfigured()) return <ProjectsNotConfigured />
  const { ref } = await params
  const data = consoleData()
  const project = await getProject(data.db, user.id, ref)
  if (!project) notFound()
  const applications = await listApplications(data.db, project.id)
  const { issuer, discovery } = projectEndpoints(data.authUrl, project.ref)
  const newApplication = (
    <Button asChild>
      <Link href={`/projects/${project.ref}/applications/new`}>
        <Plus aria-hidden />
        New application
      </Link>
    </Button>
  )

  return (
    <>
      <ProjectHeader
        project={project}
        current="setup"
        actions={applications.length > 0 ? newApplication : null}
      />

      <section aria-labelledby="endpoints" className="grid gap-4">
        <h2 id="endpoints" className="text-lg font-semibold">
          OpenID Connect
        </h2>
        <Card className="grid grid-cols-[minmax(0,1fr)] gap-4 p-5">
          <CopyField label="Issuer" value={issuer} />
          <CopyField label="Discovery URL" value={discovery} />
        </Card>
      </section>

      <section aria-labelledby="applications" className="grid gap-4">
        <h2 id="applications" className="text-lg font-semibold">
          Applications
        </h2>
        {applications.length === 0 ? (
          <EmptyState
            icon={AppWindow}
            title="No applications yet"
            description="Register your app with its redirect URL to get a client ID and secret."
            action={newApplication}
          />
        ) : (
          <ul className="grid gap-4">
            {applications.map((app) => (
              <li key={app.clientId}>
                <Card className="grid grid-cols-[minmax(0,1fr)] gap-4 p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">{app.name}</h3>
                    <Badge>{app.type === "spa" ? "Single-page app" : "Web app"}</Badge>
                  </div>
                  <CopyField label="Client ID" value={app.clientId} />
                  <div className="grid gap-1">
                    <span className="text-sm font-medium">Redirect URIs</span>
                    <ul className="grid gap-1 font-mono text-sm text-text-muted">
                      {app.redirectUris.map((uri) => (
                        <li key={uri} className="break-all">
                          {uri}
                        </li>
                      ))}
                    </ul>
                  </div>
                  {app.postLogoutRedirectUris.length > 0 ? (
                    <div className="grid gap-1">
                      <span className="text-sm font-medium">Post-logout redirect URIs</span>
                      <ul className="grid gap-1 font-mono text-sm text-text-muted">
                        {app.postLogoutRedirectUris.map((uri) => (
                          <li key={uri} className="break-all">
                            {uri}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {applications[0] ? (
        <section aria-labelledby="connect" className="grid gap-4">
          <h2 id="connect" className="text-lg font-semibold">
            Connect a Next.js app
          </h2>
          <p className="text-sm text-text-muted">
            Add these variables to your app (locally in .env.local, on Vercel in the project&apos;s
            Environment Variables). Then use the Auth.js provider below.
          </p>
          <CodeBlock
            title=".env.local"
            code={envSnippet(
              issuer,
              applications[0].clientId,
              applications[0].type === "spa" ? null : undefined,
            )}
          />
          <CodeBlock title="auth.ts (Auth.js)" code={authJsSnippet} />
        </section>
      ) : null}
    </>
  )
}
