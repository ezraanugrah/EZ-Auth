"use client"

import { Alert, AuthCard, Button, Divider, Field, Input, PasswordInput, SocialButton } from "@ezauth/ui"
import Link from "next/link"
import { type FormEvent, useState } from "react"
import { authClient, authErrorMessage } from "../../../lib/auth-client"
import { useHydrated } from "../../../lib/use-hydrated"

export function SignInForm({ github, initialError }: { github: boolean; initialError?: string }) {
  const hydrated = useHydrated()
  const [error, setError] = useState(authErrorMessage(initialError))
  const [unverified, setUnverified] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get("email") ?? "")
    setPending(true)
    setError(null)
    setNotice(null)
    setUnverified(null)
    const result = await authClient.signIn.email({
      email,
      password: String(form.get("password") ?? ""),
    })
    if (result.error) {
      setPending(false)
      setError(authErrorMessage(result.error))
      if (result.error.code === "EMAIL_NOT_VERIFIED") setUnverified(email)
      return
    }
    window.location.assign("/dashboard")
  }

  async function resend() {
    if (!unverified) return
    setPending(true)
    const result = await authClient.sendVerificationEmail({ email: unverified, callbackURL: "/verify-email" })
    setPending(false)
    if (result.error) return setError(authErrorMessage(result.error))
    setError(null)
    setUnverified(null)
    setNotice("We sent a new link. It works for one hour.")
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

  return (
    <AuthCard
      title="Sign in to EZ Auth"
      description="Manage your projects, users and keys."
      footer={
        <>
          No account?{" "}
          <Link href="/sign-up" className="font-medium text-accent hover:underline">
            Sign up
          </Link>
        </>
      }
    >
      {error ? (
        <Alert variant="danger" title={error}>
          {unverified ? (
            <Button type="button" variant="secondary" size="sm" onClick={resend} disabled={pending}>
              Send a new link
            </Button>
          ) : null}
        </Alert>
      ) : null}
      {notice ? <Alert variant="success" title={notice} /> : null}
      {github ? (
        <>
          <SocialButton provider="github" onClick={withGitHub} disabled={pending} />
          <Divider />
        </>
      ) : null}
      <form method="post" onSubmit={onSubmit} className="grid gap-4">
        <Field label="Email">
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Password">
          <PasswordInput name="password" autoComplete="current-password" required />
        </Field>
        <div className="-mt-2 text-right text-sm">
          <Link href="/forgot-password" className="text-accent hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" loading={pending} disabled={!hydrated}>
          Continue
        </Button>
      </form>
    </AuthCard>
  )
}
