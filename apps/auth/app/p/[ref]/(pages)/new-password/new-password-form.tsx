"use client"

import { Alert, AuthCard, authErrorMessage, Button, Field, PasswordInput, useHydrated } from "@ezauth/ui"
import { type FormEvent, type ReactNode, useState } from "react"
import { projectClient } from "../../../../../lib/auth-client"
import { pagePath, withReturnTo } from "../../../../../lib/oauth-request"

export interface NewPasswordFormProps {
  projectRef: string
  token: string
  logo: ReactNode
  returnTo: string | null
}

export function NewPasswordForm({ projectRef, token, logo, returnTo }: NewPasswordFormProps) {
  const hydrated = useHydrated()
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError(null)
    const result = await projectClient(projectRef).resetPassword({
      newPassword: String(form.get("password") ?? ""),
      token,
    })
    setPending(false)
    if (result.error) return setError(authErrorMessage(result.error))
    setDone(true)
  }

  if (done) {
    return (
      <AuthCard title="Password changed" logo={logo}>
        <Alert variant="success" title="Your new password is set.">
          For your safety, every device that was signed in has been signed out.
        </Alert>
        <Button asChild>
          {/* With an application, its request: the provider shows the sign-in page, then returns to it. */}
          <a href={returnTo ?? pagePath(projectRef, "sign-in")}>Sign in</a>
        </Button>
      </AuthCard>
    )
  }

  return (
    <AuthCard title="Choose a new password" logo={logo}>
      {error ? (
        <Alert variant="danger" title={error}>
          <a
            href={withReturnTo(projectRef, "forgot-password", returnTo)}
            className="text-link hover:underline"
          >
            Ask for a new link
          </a>
        </Alert>
      ) : null}
      <form method="post" onSubmit={onSubmit} className="grid gap-4">
        <Field label="New password" help="8 to 128 characters.">
          <PasswordInput name="password" autoComplete="new-password" required minLength={8} maxLength={128} />
        </Field>
        <Button type="submit" loading={pending} disabled={!hydrated}>
          Set password
        </Button>
      </form>
    </AuthCard>
  )
}
