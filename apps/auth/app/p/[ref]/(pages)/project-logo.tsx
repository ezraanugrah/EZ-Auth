import type { TenantProject } from "@ezauth/tenancy"

/**
 * The project's logo on its hosted pages, or its initial on the brand color. The logo URL is https only and
 * never fetched by the server; no Referer is sent with it.
 */
export function ProjectLogo({ project }: { project: Pick<TenantProject, "name" | "brand"> }) {
  if (project.brand.logoUrl) {
    return (
      // biome-ignore lint/performance/noImgElement: a developer's logo on another host; next/image would fetch it through this server.
      <img
        src={project.brand.logoUrl}
        alt={`${project.name} logo`}
        referrerPolicy="no-referrer"
        className="size-12 rounded-control object-contain"
      />
    )
  }
  return (
    <span
      aria-hidden
      className="grid size-12 place-items-center rounded-control bg-accent text-xl font-semibold text-accent-fg"
    >
      {project.name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  )
}
