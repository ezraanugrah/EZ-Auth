import { cn } from "../lib/cn.ts"

/** Up to two initials from a name ("Ada Lovelace" → "AL"), or the first letter of an email. */
export function initials(name: string | null | undefined, email?: string | null): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean)
  if (words.length > 0) {
    const first = words[0]?.[0] ?? ""
    const last = words.length > 1 ? (words.at(-1)?.[0] ?? "") : ""
    return (first + last).toUpperCase()
  }
  return (email?.trim()[0] ?? "?").toUpperCase()
}

export interface AvatarProps {
  name?: string | null
  email?: string | null
  className?: string
}

/** A round badge with initials. Decorative: put the name or email next to it as text. */
export function Avatar({ name, email, className }: AvatarProps) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-fg select-none",
        className,
      )}
    >
      {initials(name, email)}
    </span>
  )
}
