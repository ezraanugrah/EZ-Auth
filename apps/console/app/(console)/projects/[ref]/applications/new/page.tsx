import { PageHeader } from "@ezauth/ui"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getProject, projectEndpoints } from "../../../../../../lib/projects"
import { consoleData, projectsConfigured, requireSession } from "../../../../../../lib/server"
import { ProjectsNotConfigured } from "../../../not-configured"
import { NewApplicationForm } from "./new-application-form"

export const metadata: Metadata = { title: "New application" }

export default async function NewApplicationPage({ params }: { params: Promise<{ ref: string }> }) {
  const { user } = await requireSession()
  if (!projectsConfigured()) return <ProjectsNotConfigured />
  const { ref } = await params
  const data = consoleData()
  const project = await getProject(data.db, user.id, ref)
  if (!project) notFound()
  return (
    <>
      <div className="grid gap-3">
        <Link href={`/projects/${project.ref}`} className="text-sm text-text-muted hover:text-text">
          ← {project.name}
        </Link>
        <PageHeader
          title="New application"
          description="An app that signs its users in through this project."
        />
      </div>
      <NewApplicationForm
        projectRef={project.ref}
        environment={project.environment}
        issuer={projectEndpoints(data.authUrl, project.ref).issuer}
      />
    </>
  )
}
