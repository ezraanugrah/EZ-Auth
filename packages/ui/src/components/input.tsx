import type { ComponentProps } from "react"
import { cn } from "../lib/cn.ts"

const control =
  "w-full rounded-control border border-border-strong bg-bg px-3 text-sm text-text placeholder:text-text-muted transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger focus-visible:border-accent"

export function Input({ className, type = "text", ...props }: ComponentProps<"input">) {
  return <input type={type} className={cn(control, "h-10", className)} {...props} />
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(control, "min-h-24 py-2", className)} {...props} />
}
