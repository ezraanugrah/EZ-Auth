import { Slot } from "radix-ui"
import type { ComponentProps, ReactNode } from "react"
import { cn } from "../lib/cn.ts"

/** Links between the pages of one thing (a project's Setup, Sign-in methods, Branding), as tabs. */
export function TabNav({
  label,
  children,
  className,
}: {
  /** Names the navigation landmark for screen readers, for example "Project". */
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <nav aria-label={label} className={cn("border-b border-border", className)}>
      <ul className="-mb-px flex gap-5 overflow-x-auto">{children}</ul>
    </nav>
  )
}

export interface TabLinkProps extends ComponentProps<"a"> {
  /** The current page: marked with `aria-current="page"`, a heavier label and an underline. */
  active?: boolean
  /** Renders the child element (for example Next.js `Link`) with the tab's styles. */
  asChild?: boolean
}

export function TabLink({ active = false, asChild = false, className, ...props }: TabLinkProps) {
  const Component = asChild ? Slot.Root : "a"
  return (
    <li className="shrink-0">
      <Component
        aria-current={active ? "page" : undefined}
        className={cn(
          "inline-flex h-10 items-center border-b-2 border-transparent text-sm text-text-muted transition-colors hover:text-text",
          active && "border-accent font-medium text-text",
          className,
        )}
        {...props}
      />
    </li>
  )
}
