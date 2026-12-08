"use client"

import { Alert, AuthCard, Button, useHydrated } from "@ezauth/ui"
import { type ReactNode, useState } from "react"
import { ensureFreshSignature, projectClient } from "../../../../../lib/auth-client"

/** What each scope lets the application do, in the user's words. */
const scopeText: Record<string, string> = {
  openid: "Confirm who you are",
  profile: "See your name and profile picture",
  email: "See your email address",
  offline_access: "Stay signed in when you are not using it",
}

export interface ConsentFormProps {
  projectRef: string
  application: string
  email: string
  scopes: string[]
  logo: ReactNode
}

export function ConsentForm({ projectRef, application, email, scopes, logo }: ConsentFormProps) {
  const hydrated = useHydrated()
  const [pending, setPending] = useState<"allow" | "deny" | null>(null)
  const [failed, setFailed] = useState(false)

  async function answer(accept: boolean) {
    setPending(accept ? "allow" : "deny")
    setFailed(false)
    if (!(await ensureFreshSignature(projectRef))) return
    // The provider answers with the application's redirect URI: a code, or access_denied.
    const result = await projectClient(projectRef).$fetch<{ url?: string }>("/oauth2/consent", {
      method: "POST",
      body: { accept },
    })
    if (result.data?.url) return window.location.assign(result.data.url)
    setPending(null)
    setFailed(true)
  }

  const known = scopes.filter((scope) => scope in scopeText)
  return (
    <AuthCard
      title={`${application} wants to access your account`}
      description={`Signed in as ${email}`}
      logo={logo}
    >
      {failed ? <Alert variant="danger" title="Something went wrong. Try again." /> : null}
      {known.length ? (
        <ul className="grid gap-2 text-sm">
          {known.map((scope) => (
            <li key={scope} className="flex gap-2">
              <span aria-hidden className="text-success">
                ✓
              </span>
              {scopeText[scope]}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Button
          type="button"
          variant="secondary"
          onClick={() => answer(false)}
          loading={pending === "deny"}
          disabled={!hydrated || pending !== null}
        >
          Deny
        </Button>
        <Button
          type="button"
          onClick={() => answer(true)}
          loading={pending === "allow"}
          disabled={!hydrated || pending !== null}
        >
          Allow
        </Button>
      </div>
    </AuthCard>
  )
}
