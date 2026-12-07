import { cn } from "../lib/cn.ts"
import { CopyButton } from "./copy-button.tsx"

export interface CopyFieldProps {
  /** Visible label, also used for the copy button ("Copy Client ID"). */
  label: string
  value: string
  className?: string
}

/** A read-only value (an ID, URL or key prefix) in monospace with a copy button. */
export function CopyField({ label, value, className }: CopyFieldProps) {
  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)] gap-1.5", className)}>
      <span className="text-sm font-medium text-text">{label}</span>
      <div className="flex h-10 items-center gap-1 rounded-control border border-border bg-surface pl-3">
        <code className="min-w-0 flex-1 truncate font-mono text-sm text-text">{value}</code>
        <CopyButton value={value} label={label} className="mr-1" />
      </div>
    </div>
  )
}
