import type { ComponentProps } from "react"
import { cn } from "../lib/cn.ts"

/** A placeholder while content loads. Decorative: announce loading elsewhere (for example with Spinner). */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return <div aria-hidden className={cn("animate-pulse rounded-control bg-muted", className)} {...props} />
}
