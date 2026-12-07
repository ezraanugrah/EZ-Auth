import { EmptyState, PageHeader } from "@ezauth/ui"
import { Users } from "lucide-react"
import type { Metadata } from "next"
import { requireSession } from "../../../lib/server"

export const metadata: Metadata = { title: "Teams" }

export default async function TeamsPage() {
  await requireSession()
  return (
    <>
      <PageHeader title="Teams" description="Share projects with the developers you work with." />
      <EmptyState
        icon={Users}
        title="No teams yet"
        description="Teams, invitations and roles (owner, admin, member) come in a later update."
      />
    </>
  )
}
