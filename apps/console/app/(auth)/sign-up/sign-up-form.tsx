"use client"

import { Alert, AuthCard, Button, Divider, Field, Input, PasswordInput, SocialButton } from "@ezauth/ui"
import Link from "next/link"
import { type FormEvent, useState } from "react"
import { authClient, authErrorMessage } from "../../../lib/auth-client"
import { useHydrated } from "../../../lib/use-hydrated"

export function SignUpForm({ github, development }: { github: boolean; development: boolean }) {
  const hydrated = useHydrated()
  const [error, setError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get("email") ?? "")
    setPending(true)
    setError(null)
    const result = await authClient.signUp.email({
      name: String(form.get("name") ?? "").trim(),
      email,
      password: String(form.get("password") ?? ""),
      callbackURL: "/verify-email",
    })
    setPending(false)
    if (result.error) return setError(authErrorMessage(result.error))
    // The answer is the same whether or not the email already had an account.
    setSentTo(email)
  }

  async function resend() {
    if (!sentTo) return
    setPending(true)
    const result = await authClient.sendVerificationEmail({ email: sentTo, callbackURL: "/verify-email" })
    setPending(false)
    if (result.error) return setError(authErrorMessage(result.error))
    setNotice("We sent a new link.")
  }

  async function withGitHub() {
    setPending(true)
    const result = await authClient.signIn.social({
      provider: "github",
      callbackURL: "/dashboard",
      errorCallbackURL: "/sign-in",
    })
    if (result.error) {
      setPending(false)
      setError(authErrorMessage(result.error))
    }
  }

  if (sentTo) {
    return (
      <AuthCard title="Check your email" description={<>We sent a link to {sentTo}.</>}>
        <p className="text-sm text-text-muted">
          Open the link to finish creating your account. It works for one hour.
        </p>
        {development ? (
          <Alert title="Development">The link is printed in the terminal that runs the console.</Alert>
        ) : null}
        {error ? <Alert variant="danger" title={error} /> : null}
        {notice ? <Alert variant="success" title={notice} /> : null}
        <Button type="button" variant="secondary" onClick={resend} loading={pending}>
          Send the link again
        </Button>
        <Link href="/sign-in" className="text-center text-sm text-accent hover:underline">
          Back to sign in
        </Link>
      </AuthCard>
    )
  }

  return (
    <AuthCard
      title="Create your EZ Auth account"
      description="Free while EZ Auth is in development."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/sign-in" className="font-medium text-accent hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      {error ? <Alert variant="danger" title={error} /> : null}
      {github ? (
        <>
          <SocialButton provider="github" onClick={withGitHub} disabled={pending} />
          <Divider />
        </>
      ) : null}
      <form method="post" onSubmit={onSubmit} className="grid gap-4">
        <Field label="Name">
          <Input name="name" autoComplete="name" required maxLength={100} />
        </Field>
        <Field label="Email">
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Password" help="8 to 128 characters.">
          <PasswordInput name="password" autoComplete="new-password" required minLength={8} maxLength={128} />
        </Field>
        <Button type="submit" loading={pending} disabled={!hydrated}>
          Create account
        </Button>
      </form>
    </AuthCard>
  )
}
