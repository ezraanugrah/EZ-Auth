"use client"

import { Alert, AuthCard, Button, Field, Input } from "@ezauth/ui"
import Link from "next/link"
import { type FormEvent, useState } from "react"
import { authClient, authErrorMessage } from "../../../lib/auth-client"
import { useHydrated } from "../../../lib/use-hydrated"

export function ForgotPasswordForm({ development }: { development: boolean }) {
  const hydrated = useHydrated()
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError(null)
    const result = await authClient.requestPasswordReset({
      email: String(form.get("email") ?? ""),
      redirectTo: "/reset-password",
    })
    setPending(false)
    if (result.error) return setError(authErrorMessage(result.error))
    setSent(true)
  }

  return (
    <AuthCard
      title="Reset your password"
      description="We will email you a link to choose a new one."
      footer={
        <Link href="/sign-in" className="font-medium text-accent hover:underline">
          Back to sign in
        </Link>
      }
    >
      {sent ? (
        <>
          {/* Same words whether or not the email has an account. */}
          <Alert variant="success" title="Check your email">
            If an account uses that email, it now has a link to reset the password. The link works for one
            hour.
          </Alert>
          {development ? (
            <Alert title="Development">The link is printed in the terminal that runs the console.</Alert>
          ) : null}
        </>
      ) : (
        <form method="post" onSubmit={onSubmit} className="grid gap-4">
          {error ? <Alert variant="danger" title={error} /> : null}
          <Field label="Email">
            <Input name="email" type="email" autoComplete="email" required />
          </Field>
          <Button type="submit" loading={pending} disabled={!hydrated}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthCard>
  )
}
