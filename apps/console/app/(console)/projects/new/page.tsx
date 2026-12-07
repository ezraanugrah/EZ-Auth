import { PageHeader } from "@ezauth/ui"
import type { Metadata } from "next"
import { projectsConfigured, requireSession } from "../../../../lib/server"
import { ProjectsNotConfigured } from "../not-configured"
import { NewProjectForm } from "./new-project-form"

export const metadata: Metadata = { title: "New project" }

export default async function NewProjectPage() {
  await requireSession()
  return (
    <>
      <PageHeader title="New project" description="One project per app. You can add more apps to it later." />
      {projectsConfigured() ? <NewProjectForm /> : <ProjectsNotConfigured />}
    </>
  )
}
