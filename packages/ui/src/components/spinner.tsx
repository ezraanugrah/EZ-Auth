import { LoaderCircle } from "lucide-react"
import type { ComponentProps } from "react"
import { cn } from "../lib/cn.ts"

export interface SpinnerProps extends ComponentProps<"span"> {
  /** Read by screen readers. Pass `null` when the surrounding control already says it is busy. */
  label?: string | null
}

export function Spinner({ label = "Loading", className, ...props }: SpinnerProps) {
  return (
    <span role={label ? "status" : undefined} className={cn("inline-flex", className)} {...props}>
      <LoaderCircle aria-hidden className="size-4 animate-spin" strokeWidth={1.75} />
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  )
}
