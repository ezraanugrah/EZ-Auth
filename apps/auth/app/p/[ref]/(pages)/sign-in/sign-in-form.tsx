"use client"

import {
  Alert,
  AuthCard,
  authErrorMessage,
  Button,
  Field,
  Input,
  PasswordInput,
  useHydrated,
} from "@ezauth/ui"
import { type FormEvent, type ReactNode, useState } from "react"
import { ensureFreshSignature, projectClient } from "../../../../../lib/auth-client"
import { pagePath, withReturnTo } from "../../../../../lib/oauth-request"

export interface SignInFormProps {
  projectRef: string
  projectName: string
  /** "to continue to <application>", from the OAuth client; null without an application. */
  application: string | null
  logo: ReactNode
  passwordEnabled: boolean
  /** The application's request at the authorize endpoint, for the other pages and emailed links. */
  returnTo: string | null
  initialError: string | null
}

export function SignInForm({
  projectRef,
  projectName,
  application,
  logo,
  passwordEnabled,
  returnTo,
  initialError,
}: SignInFormProps) {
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
    if (!(await ensureFreshSignature(projectRef))) return
    const result = await projectClient(projectRef).signIn.email({
      email,
      password: String(form.get("password") ?? ""),
      // With an application, the provider answers with its redirect URI and a code. Without one, the
      // signed-in page.
      ...(returnTo ? {} : { callbackURL: pagePath(projectRef, "signed-in") }),
    })
    if (result.error) {
      setPending(false)
      setError(authErrorMessage(result.error))
      if (result.error.code === "EMAIL_NOT_VERIFIED") setUnverified(email)
      return
    }
    // The client follows { redirect: true, url } itself; the button stays busy while the browser leaves.
    if (!result.data?.redirect) window.location.assign(pagePath(projectRef, "signed-in"))
  }

  async function resend() {
    if (!unverified) return
    setPending(true)
    if (!(await ensureFreshSignature(projectRef))) return
    const result = await projectClient(projectRef).sendVerificationEmail({
      email: unverified,
      callbackURL: withReturnTo(projectRef, "email-verified", returnTo),
    })
    setPending(false)
    if (result.error) return setError(authErrorMessage(result.error))
    setError(null)
    setUnverified(null)
    setNotice("We sent a new link. It works for one hour.")
  }

  return (
    <AuthCard
      title={`Sign in to ${projectName}`}
      description={application ? `to continue to ${application}` : undefined}
      logo={logo}
      footer={
        passwordEnabled ? (
          <>
            No account?{" "}
            <a
              href={withReturnTo(projectRef, "sign-up", returnTo)}
              className="font-medium text-link hover:underline"
            >
              Sign up
            </a>
          </>
        ) : undefined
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
      {passwordEnabled ? (
        <form method="post" onSubmit={onSubmit} className="grid gap-4">
          <Field label="Email">
            <Input name="email" type="email" autoComplete="email" required />
          </Field>
          <Field label="Password">
            <PasswordInput name="password" autoComplete="current-password" required />
          </Field>
          <div className="-mt-2 text-right text-sm">
            <a
              href={withReturnTo(projectRef, "forgot-password", returnTo)}
              className="text-link hover:underline"
            >
              Forgot password?
            </a>
          </div>
          <Button type="submit" loading={pending} disabled={!hydrated}>
            Continue
          </Button>
        </form>
      ) : (
        <Alert title="Sign-in is not available yet">
          This project's sign-in methods are coming soon. Try again later.
        </Alert>
      )}
    </AuthCard>
  )
}
