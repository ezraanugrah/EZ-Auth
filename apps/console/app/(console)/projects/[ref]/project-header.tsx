import { Badge, PageHeader, TabLink, TabNav } from "@ezauth/ui"
import Link from "next/link"
import type { ReactNode } from "react"
import type { ProjectSummary } from "../../../../lib/projects"

const tabs = [
  { page: "setup", label: "Setup", path: "" },
  { page: "sign-in-methods", label: "Sign-in methods", path: "/sign-in-methods" },
  { page: "branding", label: "Branding", path: "/branding" },
] as const

export type ProjectPage = (typeof tabs)[number]["page"]

/** The top of every project page: back link, name, ref, environment and the project's tabs. */
export function ProjectHeader({
  project,
  current,
  actions,
}: {
  project: Pick<ProjectSummary, "ref" | "name" | "environment">
  current: ProjectPage
  actions?: ReactNode
}) {
  return (
    <div className="grid gap-3">
      <Link href="/projects" className="text-sm text-text-muted hover:text-text">
        ← Projects
      </Link>
      <PageHeader
        title={project.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{project.ref}</span>
            <Badge variant={project.environment === "production" ? "success" : "neutral"}>
              {project.environment === "production" ? "Production" : "Development"}
            </Badge>
          </span>
        }
        actions={actions}
      />
      <TabNav label="Project" className="mt-2">
        {tabs.map((tab) => (
          <TabLink key={tab.page} asChild active={tab.page === current}>
            <Link href={`/projects/${project.ref}${tab.path}`}>{tab.label}</Link>
          </TabLink>
        ))}
      </TabNav>
    </div>
  )
}
