"use client"

import { Button } from "@ezauth/ui"
import { useState } from "react"
import { authClient } from "../../lib/auth-client"

export function SignOutButton() {
  const [pending, setPending] = useState(false)
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      loading={pending}
      onClick={async () => {
        setPending(true)
        await authClient.signOut()
        window.location.assign("/sign-in")
      }}
    >
      Sign out
    </Button>
  )
}
