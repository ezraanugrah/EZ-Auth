"use client"

import { Slot } from "radix-ui"
import { type ReactNode, useId } from "react"
import { cn } from "../lib/cn.ts"
import { Label } from "./label.tsx"

export interface FieldProps {
  label: ReactNode
  /** Help text under the control. */
  help?: ReactNode
  /** Error text; marks the control invalid. Errors say what happened and what to do. */
  error?: ReactNode
  /** Exactly one control (Input, PasswordInput, Textarea…). It receives `id`, `aria-describedby`, `aria-invalid`. */
  children: ReactNode
  className?: string
}

/** Label, control, help and error, wired together for assistive technology. */
export function Field({ label, help, error, children, className }: FieldProps) {
  const id = useId()
  const helpId = help ? `${id}-help` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [errorId, helpId].filter(Boolean).join(" ") || undefined
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <Slot.Root id={id} aria-describedby={describedBy} aria-invalid={error ? true : undefined}>
        {children}
      </Slot.Root>
      {error ? (
        <p id={errorId} className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {help ? (
        <p id={helpId} className="text-sm text-text-muted">
          {help}
        </p>
      ) : null}
    </div>
  )
}
