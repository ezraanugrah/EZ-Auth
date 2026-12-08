"use client"

import type { SocialProvider } from "@ezauth/tenancy/settings"
import {
  Alert,
  AuthCard,
  authErrorMessage,
  Button,
  Divider,
  Field,
  Input,
  PasswordInput,
  useHydrated,
} from "@ezauth/ui"
import { type FormEvent, type ReactNode, useState } from "react"
import { projectClient } from "../../../../../lib/auth-client"
import { pagePath, withReturnTo } from "../../../../../lib/oauth-request"
import { SocialButtons } from "../social-buttons"

export interface SignUpFormProps {
  projectRef: string
  projectName: string
  application: string | null
  logo: ReactNode
  /** GitHub and Google create the account too, with the email they have verified. */
  socialProviders: SocialProvider[]
  returnTo: string | null
  development: boolean
}

export function SignUpForm({
  projectRef,
  projectName,
  application,
  logo,
  socialProviders,
  returnTo,
  development,
}: SignUpFormProps) {
  const hydrated = useHydrated()
  const [error, setError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // The verification link signs the user in and returns them to the application, if there is one.
  const callbackURL = withReturnTo(projectRef, "email-verified", returnTo)
  const signIn = returnTo ?? pagePath(projectRef, "sign-in")

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get("email") ?? "")
    setPending(true)
    setError(null)
    const result = await projectClient(projectRef).signUp.email({
      name: String(form.get("name") ?? "").trim(),
      email,
      password: String(form.get("password") ?? ""),
      callbackURL,
    })
    setPending(false)
    if (result.error) return setError(authErrorMessage(result.error))
    // The answer is the same whether or not the email already had an account.
    setSentTo(email)
  }

  async function resend() {
    if (!sentTo) return
    setPending(true)
    const result = await projectClient(projectRef).sendVerificationEmail({ email: sentTo, callbackURL })
    setPending(false)
    if (result.error) return setError(authErrorMessage(result.error))
    setNotice("We sent a new link.")
  }

  if (sentTo) {
    return (
      <AuthCard title="Check your email" description={<>We sent a link to {sentTo}.</>} logo={logo}>
        <p className="text-sm text-text-muted">
          Open the link to finish creating your account. It works for one hour.
        </p>
        {development ? (
          <Alert title="Development">
            The link is printed in the terminal that runs the hosted auth app.
          </Alert>
        ) : null}
        {error ? <Alert variant="danger" title={error} /> : null}
        {notice ? <Alert variant="success" title={notice} /> : null}
        <Button type="button" variant="secondary" onClick={resend} loading={pending}>
          Send the link again
        </Button>
        <a href={signIn} className="text-center text-sm text-link hover:underline">
          Back to sign in
        </a>
      </AuthCard>
    )
  }

  return (
    <AuthCard
      title={`Create your ${projectName} account`}
      description={application ? `to continue to ${application}` : undefined}
      logo={logo}
      footer={
        <>
          Already have an account?{" "}
          <a href={signIn} className="font-medium text-link hover:underline">
            Sign in
          </a>
        </>
      }
    >
      {error ? <Alert variant="danger" title={error} /> : null}
      {socialProviders.length ? (
        <>
          <SocialButtons
            projectRef={projectRef}
            providers={socialProviders}
            returnTo={returnTo}
            disabled={!hydrated || pending}
            onError={setError}
          />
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
