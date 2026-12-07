import { Logo, PageHeader } from "@ezauth/ui"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { consolePaths } from "../../lib/auth"
import { authConfigured, getSession } from "../../lib/server"
import { SignOutButton } from "./sign-out-button"

export const metadata: Metadata = { title: "Dashboard" }

/** Placeholder for the signed-in console until the shell (Roadmap 2.4). */
export default async function DashboardPage() {
  const session = authConfigured() ? await getSession() : null
  if (!session) redirect(consolePaths.signIn)
  const { user } = session
  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between border-b border-border px-6 py-3">
        <Logo />
        <div className="flex items-center gap-3 text-sm">
          <span className="text-text-muted" data-testid="signed-in-as">
            {user.email}
          </span>
          <SignOutButton />
        </div>
      </header>
      <main className="mx-auto grid max-w-3xl gap-6 px-6 py-12">
        <PageHeader
          title={`Welcome, ${user.name || user.email}`}
          description="Your account is ready. Teams and projects come next."
        />
      </main>
    </div>
  )
}
