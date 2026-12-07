import { AppShell, Logo } from "@ezauth/ui"
import Link from "next/link"
import type { ReactNode } from "react"
import { requireSession } from "../../lib/server"
import { AccountMenu } from "./account-menu"
import { ConsoleNav, MobileNav } from "./console-nav"

/** Every signed-in page of the console shares this shell (Roadmap 2.4). Each page checks the session too. */
export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const { user } = await requireSession()
  return (
    <AppShell
      header={
        <>
          <MobileNav />
          <Link href="/dashboard" aria-label="EZ Auth, overview" className="rounded-control">
            <Logo />
          </Link>
          <div className="ml-auto">
            <AccountMenu name={user.name} email={user.email} />
          </div>
        </>
      }
      sidebar={<ConsoleNav />}
    >
      {children}
    </AppShell>
  )
}
