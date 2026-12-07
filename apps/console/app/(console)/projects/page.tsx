import { Badge, Button, Card, EmptyState, PageHeader } from "@ezauth/ui"
import { FolderKanban, Plus } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { listProjects } from "../../../lib/projects"
import { consoleData, projectsConfigured, requireSession } from "../../../lib/server"
import { ProjectsNotConfigured } from "./not-configured"

export const metadata: Metadata = { title: "Projects" }

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })

export default async function ProjectsPage() {
  const { user } = await requireSession()
  const header = (action: boolean) => (
    <PageHeader
      title="Projects"
      description="Each project is one app's sign-in: its users, methods and keys."
      actions={
        action ? (
          <Button asChild>
            <Link href="/projects/new">
              <Plus aria-hidden />
              New project
            </Link>
          </Button>
        ) : null
      }
    />
  )
  if (!projectsConfigured()) {
    return (
      <>
        {header(false)}
        <ProjectsNotConfigured />
      </>
    )
  }
  const projects = await listProjects(consoleData().db, user.id)
  if (projects.length === 0) {
    return (
      <>
        {header(false)}
        <EmptyState
          icon={FolderKanban}
          title="No projects yet"
          description="Create a project for your app. It gets its own hosted sign-in page and OpenID Connect issuer."
          action={
            <Button asChild>
              <Link href="/projects/new">
                <Plus aria-hidden />
                New project
              </Link>
            </Button>
          }
        />
      </>
    )
  }
  return (
    <>
      {header(true)}
      <ul className="grid gap-4 md:grid-cols-2">
        {projects.map((project) => (
          <li key={project.ref}>
            <Card className="relative h-full p-5 transition-colors hover:bg-surface">
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-semibold">
                  <Link href={`/projects/${project.ref}`} className="after:absolute after:inset-0">
                    {project.name}
                  </Link>
                </h2>
                <Badge variant={project.environment === "production" ? "success" : "neutral"}>
                  {project.environment === "production" ? "Production" : "Development"}
                </Badge>
              </div>
              <p className="mt-2 font-mono text-sm text-text-muted">{project.ref}</p>
              <p className="mt-1 text-sm text-text-muted">Created {dateFormat.format(project.createdAt)}</p>
            </Card>
          </li>
        ))}
      </ul>
    </>
  )
}
