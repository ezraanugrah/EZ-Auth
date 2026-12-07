"use client"

import { Check, Copy } from "lucide-react"
import { useEffect, useState } from "react"
import { cn } from "../lib/cn.ts"

export interface CopyButtonProps {
  value: string
  /** What is copied, for the accessible name ("Copy client ID"). */
  label: string
  className?: string
}

/** Copies `value` to the clipboard and says so for two seconds (visibly and to screen readers). */
export function CopyButton({ value, label, className }: CopyButtonProps) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard.writeText(value).then(() => setCopied(true))}
      aria-label={copied ? `${label}: copied` : `Copy ${label}`}
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-control text-text-muted hover:bg-muted hover:text-text",
        className,
      )}
    >
      {copied ? (
        <Check aria-hidden className="size-4 text-success" />
      ) : (
        <Copy aria-hidden className="size-4" />
      )}
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </button>
  )
}
