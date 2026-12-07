import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { cn } from "../lib/cn.ts"

export interface EmptyStateProps {
  icon?: LucideIcon
  title: string
  description?: ReactNode
  /** Usually one primary Button. */
  action?: ReactNode
  className?: string
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-3 rounded-card border border-dashed border-border px-6 py-12 text-center",
        className,
      )}
    >
      {Icon ? <Icon aria-hidden className="size-6 text-text-muted" strokeWidth={1.75} /> : null}
      <div className="grid gap-1">
        <p className="font-medium text-text">{title}</p>
        {description ? <p className="max-w-sm text-sm text-text-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  )
}
