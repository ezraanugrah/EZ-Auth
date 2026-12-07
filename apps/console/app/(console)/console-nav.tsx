"use client"

import {
  Button,
  NavLink,
  NavSection,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@ezauth/ui"
import { FolderKanban, LayoutDashboard, Menu, Settings, Users } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"

/** The console's pages, in sidebar order. */
export const consoleNav = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/teams", label: "Teams", icon: Users },
  { href: "/settings", label: "Settings", icon: Settings },
] as const

function isCurrent(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`)
}

/** The sidebar navigation. `onNavigate` lets the drawer close after a link is chosen. */
export function ConsoleNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname()
  return (
    <NavSection label="Console">
      {consoleNav.map(({ href, label, icon: Icon }) => (
        <li key={href}>
          <NavLink asChild active={isCurrent(pathname, href)}>
            <Link href={href} onClick={onNavigate}>
              <Icon aria-hidden strokeWidth={1.75} />
              {label}
            </Link>
          </NavLink>
        </li>
      ))}
    </NavSection>
  )
}

/** Under 1024 px: a menu button that opens the same navigation in a drawer. */
export function MobileNav() {
  const [open, setOpen] = useState(false)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Open menu" className="-ml-2 lg:hidden">
          <Menu aria-hidden />
        </Button>
      </SheetTrigger>
      <SheetContent>
        <SheetTitle>Menu</SheetTitle>
        <SheetDescription className="sr-only">Pages of the EZ Auth console</SheetDescription>
        <ConsoleNav onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  )
}
