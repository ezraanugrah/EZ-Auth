"use client"

import { Button, useHydrated } from "@ezauth/ui"
import { useState } from "react"
import { projectClient } from "../../../../../lib/auth-client"
import { pagePath } from "../../../../../lib/oauth-request"

export function SignOutButton({ projectRef }: { projectRef: string }) {
  const hydrated = useHydrated()
  const [pending, setPending] = useState(false)

  async function signOut() {
    setPending(true)
    await projectClient(projectRef).signOut()
    window.location.assign(pagePath(projectRef, "sign-in"))
  }

  return (
    <Button type="button" variant="secondary" onClick={signOut} loading={pending} disabled={!hydrated}>
      Sign out
    </Button>
  )
}
