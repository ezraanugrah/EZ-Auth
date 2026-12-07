"use client"

import {
  Avatar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@ezauth/ui"
import { ChevronDown, LogOut, Settings } from "lucide-react"
import Link from "next/link"
import { authClient } from "../../lib/auth-client"

/** The account menu at the right of the top bar: who is signed in, account settings, sign-out. */
export function AccountMenu({ name, email }: { name: string; email: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex items-center gap-2 rounded-control p-1 text-sm text-text-muted hover:bg-muted hover:text-text sm:pr-2">
        <Avatar name={name} email={email} />
        {/* The name comes from this text (no aria-label), so it also contains the visible email (WCAG 2.5.3). */}
        <span className="sr-only">Account menu for {email}</span>
        <span aria-hidden className="hidden max-w-56 truncate sm:inline" data-testid="signed-in-as">
          {email}
        </span>
        <ChevronDown aria-hidden className="hidden size-4 sm:inline" strokeWidth={1.75} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="grid gap-0.5">
          <span className="truncate text-sm font-medium text-text">{name || email}</span>
          <span className="truncate">{email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings aria-hidden />
            Account settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={async () => {
            await authClient.signOut()
            window.location.assign("/sign-in")
          }}
        >
          <LogOut aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
