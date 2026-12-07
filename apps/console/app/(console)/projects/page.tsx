import { EmptyState, PageHeader } from "@ezauth/ui"
import { FolderKanban } from "lucide-react"
import type { Metadata } from "next"
import { requireSession } from "../../../lib/server"

export const metadata: Metadata = { title: "Projects" }

export default async function ProjectsPage() {
  await requireSession()
  return (
    <>
      <PageHeader
        title="Projects"
        description="Each project is one app's sign-in: its users, methods and keys."
      />
      <EmptyState
        icon={FolderKanban}
        title="No projects yet"
        description="Creating projects is the next update of the console. Each project gets its own hosted sign-in page and OpenID Connect issuer."
      />
    </>
  )
}
