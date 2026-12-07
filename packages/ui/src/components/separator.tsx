import type { ComponentProps } from "react"
import { cn } from "../lib/cn.ts"

export function Separator({ className, ...props }: ComponentProps<"hr">) {
  return <hr className={cn("border-0 border-t border-border", className)} {...props} />
}

/** A rule with a word in the middle, such as "or" between social and email sign-in. */
export function Divider({ children = "or", className }: { children?: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3 text-xs text-text-muted", className)}>
      <span aria-hidden className="h-px flex-1 bg-border" />
      {children}
      <span aria-hidden className="h-px flex-1 bg-border" />
    </div>
  )
}
