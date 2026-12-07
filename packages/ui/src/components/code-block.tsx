import { cn } from "../lib/cn.ts"
import { CopyButton } from "./copy-button.tsx"

export interface CodeBlockProps {
  code: string
  /** Shown above the code, e.g. ".env.local" or "auth.ts". */
  title?: string
  className?: string
}

/** Code with a copy button. Copies exactly `code` (no prompts or line numbers). Highlighting comes later. */
export function CodeBlock({ code, title, className }: CodeBlockProps) {
  return (
    <div className={cn("overflow-hidden rounded-card border border-border bg-surface", className)}>
      <div className="flex items-center justify-between border-b border-border py-1 pr-1 pl-4">
        <span className="font-mono text-xs text-text-muted">{title ?? "Code"}</span>
        <CopyButton value={code} label={title ?? "code"} />
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-sm leading-6 text-text">
        <code>{code}</code>
      </pre>
    </div>
  )
}
