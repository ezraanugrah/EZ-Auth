"use client"

import { Alert, AuthCard, authErrorMessage, Button, Field, Input, useHydrated } from "@ezauth/ui"
import { type FormEvent, type ReactNode, useState } from "react"
import { projectClient } from "../../../../../lib/auth-client"
import { pagePath, withReturnTo } from "../../../../../lib/oauth-request"

export interface ForgotPasswordFormProps {
  projectRef: string
  logo: ReactNode
  returnTo: string | null
  development: boolean
}

export function ForgotPasswordForm({ projectRef, logo, returnTo, development }: ForgotPasswordFormProps) {
  const hydrated = useHydrated()
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError(null)
    const result = await projectClient(projectRef).requestPasswordReset({
      email: String(form.get("email") ?? ""),
      redirectTo: withReturnTo(projectRef, "new-password", returnTo),
    })
    setPending(false)
    if (result.error) return setError(authErrorMessage(result.error))
    setSent(true)
  }

  return (
    <AuthCard
      title="Reset your password"
      description="We will email you a link to choose a new one."
      logo={logo}
      footer={
        <a
          href={returnTo ?? pagePath(projectRef, "sign-in")}
          className="font-medium text-link hover:underline"
        >
          Back to sign in
        </a>
      }
    >
      {sent ? (
        <>
          {/* The same answer whether or not the email has an account. */}
          <Alert variant="success" title="Check your email">
            If an account uses this email, we sent it a link. It works for one hour.
          </Alert>
          {development ? (
            <Alert title="Development">
              The link is printed in the terminal that runs the hosted auth app.
            </Alert>
          ) : null}
        </>
      ) : (
        <>
          {error ? <Alert variant="danger" title={error} /> : null}
          <form method="post" onSubmit={onSubmit} className="grid gap-4">
            <Field label="Email">
              <Input name="email" type="email" autoComplete="email" required />
            </Field>
            <Button type="submit" loading={pending} disabled={!hydrated}>
              Send the link
            </Button>
          </form>
        </>
      )}
    </AuthCard>
  )
}
