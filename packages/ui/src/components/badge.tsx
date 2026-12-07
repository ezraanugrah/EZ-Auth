import { cva, type VariantProps } from "class-variance-authority"
import type { ComponentProps } from "react"
import { cn } from "../lib/cn.ts"

export const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap [&_svg]:size-3",
  {
    variants: {
      variant: {
        neutral: "border-border bg-muted text-text-muted",
        accent: "border-accent/40 text-accent",
        success: "border-success/40 text-success",
        warning: "border-warning/40 text-warning",
        danger: "border-danger/40 text-danger",
      },
    },
    defaultVariants: { variant: "neutral" },
  },
)

export interface BadgeProps extends ComponentProps<"span">, VariantProps<typeof badgeVariants> {}

/** A short label. Status badges carry a word (and often an icon), never color alone. */
export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

const dotColor = {
  neutral: "bg-text-muted",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
}

export interface StatusDotProps extends ComponentProps<"span"> {
  status: keyof typeof dotColor
  /** Always visible: the dot alone would be color-only information. */
  children: string
}

export function StatusDot({ status, children, className, ...props }: StatusDotProps) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-sm text-text", className)} {...props}>
      <span aria-hidden className={cn("size-2 rounded-full", dotColor[status])} />
      {children}
    </span>
  )
}
