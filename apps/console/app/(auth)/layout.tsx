import type { ReactNode } from "react"

/** Sign-in, sign-up and recovery pages: one centered card. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return <main className="flex min-h-dvh items-center justify-center py-12">{children}</main>
}
