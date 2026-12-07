"use client"

import { Alert, AuthCard, Button, Field, PasswordInput } from "@ezauth/ui"
import Link from "next/link"
import { type FormEvent, useState } from "react"
import { authClient, authErrorMessage } from "../../../lib/auth-client"
import { useHydrated } from "../../../lib/use-hydrated"

export function ResetPasswordForm({ token }: { token: string }) {
  const hydrated = useHydrated()
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError(null)
    const result = await authClient.resetPassword({ newPassword: String(form.get("password") ?? ""), token })
    setPending(false)
    if (result.error) return setError(authErrorMessage(result.error))
    setDone(true)
  }

  if (done) {
    return (
      <AuthCard title="Password changed">
        <Alert variant="success" title="Your new password is set.">
          For your safety, every device that was signed in has been signed out.
        </Alert>
        <Button asChild>
          <Link href="/sign-in">Sign in</Link>
        </Button>
      </AuthCard>
    )
  }

  return (
    <AuthCard title="Choose a new password">
      <form method="post" onSubmit={onSubmit} className="grid gap-4">
        {error ? <Alert variant="danger" title={error} /> : null}
        <Field label="New password" help="8 to 128 characters.">
          <PasswordInput name="password" autoComplete="new-password" required minLength={8} maxLength={128} />
        </Field>
        <Button type="submit" loading={pending} disabled={!hydrated}>
          Save password
        </Button>
      </form>
    </AuthCard>
  )
}
