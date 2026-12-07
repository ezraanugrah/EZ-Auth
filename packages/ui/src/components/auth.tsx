import type { ComponentProps, ReactNode } from "react"
import { cn } from "../lib/cn.ts"
import { LogoMark } from "./logo.tsx"

export interface AuthCardProps {
  /** "Sign in to Acme" */
  title: string
  /** "to continue to Acme Web": the application name comes from the OAuth client. */
  description?: ReactNode
  /** The project's logo (an <img> with alt text); the EZ Auth mark when absent. */
  logo?: ReactNode
  children: ReactNode
  footer?: ReactNode
  className?: string
}

/** The hosted pages' centered card: 400 px wide on desktop, full width with 16 px padding on phones. */
export function AuthCard({ title, description, logo, children, footer, className }: AuthCardProps) {
  return (
    <div className={cn("mx-auto w-full max-w-[400px] px-4 sm:px-0", className)}>
      <div className="grid gap-6 rounded-dialog border border-border bg-bg p-6 sm:p-8">
        <div className="grid justify-items-center gap-3 text-center">
          {logo ?? <LogoMark className="size-10" />}
          <div className="grid gap-1">
            <h1 className="text-xl font-semibold tracking-tight text-text">{title}</h1>
            {description ? <p className="text-sm text-text-muted">{description}</p> : null}
          </div>
        </div>
        {children}
        {footer ? <div className="text-center text-sm text-text-muted">{footer}</div> : null}
      </div>
      <p className="mt-4 text-center text-xs text-text-muted">Secured by EZ Auth</p>
    </div>
  )
}

const providers = {
  github: {
    name: "GitHub",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden className="size-5 fill-current">
        <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
      </svg>
    ),
  },
  google: {
    name: "Google",
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden className="size-5">
        <path
          fill="#4285F4"
          d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81Z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3a7.2 7.2 0 0 1-10.71-3.78h-4v3.1A12 12 0 0 0 12 24Z"
        />
        <path fill="#FBBC05" d="M5.35 14.32a7.2 7.2 0 0 1 0-4.64v-3.1h-4a12 12 0 0 0 0 10.84l4-3.1Z" />
        <path
          fill="#EA4335"
          d="M12 4.77c1.76 0 3.34.6 4.58 1.8l3.43-3.43A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.35 6.58l4 3.1A7.15 7.15 0 0 1 12 4.77Z"
        />
      </svg>
    ),
  },
}

export interface SocialButtonProps extends Omit<ComponentProps<"button">, "children"> {
  provider: keyof typeof providers
}

/** "Continue with GitHub/Google", with the provider's own logo in its own colors. */
export function SocialButton({ provider, className, type = "button", ...props }: SocialButtonProps) {
  const { name, icon } = providers[provider]
  return (
    <button
      type={type}
      className={cn(
        "inline-flex h-11 w-full items-center justify-center gap-3 rounded-control border border-border-strong bg-bg px-4 text-sm font-medium text-text transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {icon}
      Continue with {name}
    </button>
  )
}
