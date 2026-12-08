import { brandVariables, cn } from "@ezauth/ui"
import type { Metadata } from "next"
import type { ReactNode } from "react"
import { hostedProject } from "../../../../lib/hosted"

type Props = { children: ReactNode; params: Promise<{ ref: string }> }

export async function generateMetadata({ params }: Omit<Props, "children">): Promise<Metadata> {
  const { project } = await hostedProject((await params).ref)
  return {
    title: { default: project.name, template: `%s · ${project.name}` },
    // A project's sign-in pages are reached from its applications, never from a search engine.
    robots: { index: false, follow: false },
  }
}

/**
 * The hosted pages of one project (Roadmap 4.2): one centered card in the project's theme. The brand color
 * replaces the accent (buttons); links and the focus ring keep the design tokens (ADR 016).
 */
export default async function HostedLayout({ children, params }: Props) {
  const { project } = await hostedProject((await params).ref)
  const { theme, color } = project.brand
  return (
    <div
      className={cn("flex min-h-dvh items-center bg-bg py-12 text-text", theme !== "auto" && theme)}
      style={brandVariables(color)}
    >
      <main className="w-full">{children}</main>
    </div>
  )
}
