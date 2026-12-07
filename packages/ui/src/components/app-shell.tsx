import { Slot } from "radix-ui"
import type { ComponentProps, ReactNode } from "react"
import { cn } from "../lib/cn.ts"

export interface AppShellProps {
  /** Contents of the top bar: menu button (small screens), logo, account menu. */
  header: ReactNode
  /** Contents of the sidebar, shown from 1024 px (under that, put the same navigation in a Sheet). */
  sidebar: ReactNode
  children: ReactNode
}

/**
 * The console layout (docs/DESIGN_SYSTEM.md §4): a skip link, a sticky top bar, a sidebar from 1024 px and
 * the content, at most 1120 px wide.
 */
export function AppShell({ header, sidebar, children }: AppShellProps) {
  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only rounded-control bg-accent px-3 py-2 text-sm font-medium text-accent-fg focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-border bg-bg px-4 lg:px-6">
        {header}
      </header>
      <div className="flex">
        <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-60 shrink-0 overflow-y-auto border-r border-border bg-surface p-3 lg:block">
          {sidebar}
        </aside>
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 px-4 py-8 outline-none sm:px-6 lg:px-8">
          <div className="mx-auto grid max-w-[1120px] grid-cols-[minmax(0,1fr)] gap-8">{children}</div>
        </main>
      </div>
    </div>
  )
}

export interface NavLinkProps extends ComponentProps<"a"> {
  /** The page this link opens is the current one: styled and announced with `aria-current="page"`. */
  active?: boolean
  /** Renders the child element (for example Next.js's Link) with these styles. */
  asChild?: boolean
}

/** A sidebar link. Put a 16 px Lucide icon and the label inside. */
export function NavLink({ active = false, asChild = false, className, ...props }: NavLinkProps) {
  const Component = asChild ? Slot.Root : "a"
  return (
    <Component
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-9 items-center gap-2 rounded-control px-2.5 text-sm text-text-muted transition-colors hover:bg-muted hover:text-text [&_svg]:size-4 [&_svg]:shrink-0",
        active && "bg-muted font-medium text-text",
        className,
      )}
      {...props}
    />
  )
}

/** A labelled group of NavLinks. */
export function NavSection({
  label,
  children,
  className,
}: {
  /** Names the navigation landmark for screen readers, for example "Console". */
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <nav aria-label={label} className={className}>
      <ul className="grid gap-0.5">{children}</ul>
    </nav>
  )
}
