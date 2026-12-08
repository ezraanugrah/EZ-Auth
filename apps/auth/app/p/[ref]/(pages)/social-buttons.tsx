"use client"

import type { SocialProvider } from "@ezauth/tenancy/settings"
import { authErrorMessage, SocialButton } from "@ezauth/ui"
import { useState } from "react"
import { ensureFreshSignature, projectClient } from "../../../../lib/auth-client"
import { withReturnTo } from "../../../../lib/oauth-request"

export interface SocialButtonsProps {
  projectRef: string
  /** The providers the project offers (on, with credentials the auth app could decrypt). */
  providers: SocialProvider[]
  returnTo: string | null
  disabled?: boolean
  onError: (message: string | null) => void
}

/**
 * "Continue with GitHub/Google". On a page the provider signed, the client sends the application's request
 * along, and the provider continues it when GitHub or Google calls back: the user lands at the
 * application with a code. Elsewhere, the callback goes to `signed-in`, which continues through
 * `return_to`. A cancelled or failed sign-in comes back to the sign-in page with the error.
 */
export function SocialButtons({ projectRef, providers, returnTo, disabled, onError }: SocialButtonsProps) {
  const [busy, setBusy] = useState<SocialProvider | null>(null)

  async function start(provider: SocialProvider) {
    setBusy(provider)
    onError(null)
    if (!(await ensureFreshSignature(projectRef))) return
    const next = withReturnTo(projectRef, "signed-in", returnTo)
    const result = await projectClient(projectRef).signIn.social({
      provider,
      callbackURL: next,
      newUserCallbackURL: next,
      errorCallbackURL: withReturnTo(projectRef, "sign-in", returnTo),
    })
    // On success the client is already on its way to the provider; the button stays busy.
    if (result.error) {
      setBusy(null)
      onError(authErrorMessage(result.error))
    }
  }

  return (
    <div className="grid gap-3">
      {providers.map((provider) => (
        <SocialButton
          key={provider}
          provider={provider}
          onClick={() => start(provider)}
          disabled={disabled || busy !== null}
          aria-busy={busy === provider || undefined}
        />
      ))}
    </div>
  )
}
