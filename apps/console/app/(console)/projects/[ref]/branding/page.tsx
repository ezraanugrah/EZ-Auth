import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getProjectSettings } from "../../../../../lib/project-settings"
import { getProject } from "../../../../../lib/projects"
import { consoleData, projectsConfigured, requireSession } from "../../../../../lib/server"
import { ProjectsNotConfigured } from "../../not-configured"
import { ProjectHeader } from "../project-header"
import { BrandingForm } from "./branding-form"

export const metadata: Metadata = { title: "Branding" }

/** The hosted pages' logo, color and theme, with a preview (3.2). */
export default async function BrandingPage({ params }: { params: Promise<{ ref: string }> }) {
  const { user } = await requireSession()
  if (!projectsConfigured()) return <ProjectsNotConfigured />
  const { ref } = await params
  const data = consoleData()
  const project = await getProject(data.db, user.id, ref)
  if (!project) notFound()
  const settings = await getProjectSettings(data.db, project.id)

  return (
    <>
      <ProjectHeader project={project} current="branding" />
      <BrandingForm
        projectRef={project.ref}
        projectName={project.name}
        brand={settings.brand}
        methods={settings.methods}
      />
    </>
  )
}
