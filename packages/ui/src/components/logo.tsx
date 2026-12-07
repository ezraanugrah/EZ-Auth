import type { ComponentProps } from "react"
import { cn } from "../lib/cn.ts"

/** The EZ Auth mark: a keyhole in a rounded square of the accent color (docs/DESIGN_SYSTEM.md §7). */
export function LogoMark({ className, ...props }: ComponentProps<"svg">) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-6", className)} {...props}>
      <rect width="24" height="24" rx="6" className="fill-accent" />
      <path
        d="M12 5.5a3.5 3.5 0 0 0-1.75 6.53L9.5 18h5l-.75-5.97A3.5 3.5 0 0 0 12 5.5Z"
        className="fill-accent-fg"
      />
    </svg>
  )
}

/** Mark and wordmark: "EZ" in 600, "Auth" in 400. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-text", className)}>
      <LogoMark />
      <span className="text-base tracking-tight">
        <span className="font-semibold">EZ</span> Auth
      </span>
    </span>
  )
}
