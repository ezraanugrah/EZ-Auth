import { cva, type VariantProps } from "class-variance-authority"
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react"
import type { ComponentProps, ReactNode } from "react"
import { cn } from "../lib/cn.ts"

const alertVariants = cva("flex gap-3 rounded-card border p-4 text-sm", {
  variants: {
    variant: {
      info: "border-border bg-surface text-text [&>svg]:text-accent",
      success: "border-success/40 bg-surface text-text [&>svg]:text-success",
      warning: "border-warning/40 bg-surface text-text [&>svg]:text-warning",
      danger: "border-danger/40 bg-surface text-text [&>svg]:text-danger",
    },
  },
  defaultVariants: { variant: "info" },
})

const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, danger: CircleAlert }

export interface AlertProps extends Omit<ComponentProps<"div">, "title">, VariantProps<typeof alertVariants> {
  title?: ReactNode
}

/** A message in the page. Danger alerts are announced (`role="alert"`); the others are polite. */
export function Alert({ variant, title, children, className, ...props }: AlertProps) {
  const Icon = icons[variant ?? "info"]
  return (
    <div
      role={variant === "danger" ? "alert" : "status"}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
      <div className="grid gap-1">
        {title ? <p className="font-medium">{title}</p> : null}
        {children ? <div className="text-text-muted">{children}</div> : null}
      </div>
    </div>
  )
}
