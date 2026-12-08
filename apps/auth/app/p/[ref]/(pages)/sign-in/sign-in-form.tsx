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
import { type FormEvent, type ReactNode, useRef, useState } from "react"
import { ensureFreshSignature, projectClient } from "../../../../../lib/auth-client"
import { withReturnTo } from "../../../../../lib/oauth-request"
import { SocialButtons } from "../social-buttons"

export interface SignInFormProps {
  projectRef: string
  projectName: string
  /** "to continue to <application>", from the OAuth client; null without an application. */
  application: string | null
  logo: ReactNode
  passwordEnabled: boolean
  magicLinkEnabled: boolean
  socialProviders: SocialProvider[]
  /** The application's request at the authorize endpoint, for the other pages and emailed links. */
  returnTo: string | null
  initialError: string | null
  development: boolean
}

/** Matches `MAGIC_LINK_MINUTES` in the tenant runtime. */
const MAGIC_LINK_MINUTES = 15

export function SignInForm({
  projectRef,
  projectName,
  application,
  logo,
  passwordEnabled,
  magicLinkEnabled,
  socialProviders,
  returnTo,
  initialError,
  development,
}: SignInFormProps) {
  const hydrated = useHydrated()
  const form = useRef<HTMLFormElement>(null)
  const [error, setError] = useState(authErrorMessage(initialError))
  const [unverified, setUnverified] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState<"password" | "link" | "resend" | null>(null)
  const [linkSentTo, setLinkSentTo] = useState<string | null>(null)
  // After a sign-in that does not continue the application's request by itself (no signed request on
  // this page, an emailed link), `signed-in` continues it through `return_to`.
  const next = withReturnTo(projectRef, "signed-in", returnTo)
  const emailMethods = passwordEnabled || magicLinkEnabled

  function reset() {
    setError(null)
    setNotice(null)
    setUnverified(null)
  }

  async function signInWithPassword(email: string, password: string) {
    setPending("password")
    reset()
    if (!(await ensureFreshSignature(projectRef))) return
    // With a signed request, the provider answers with the application's redirect URI and a code.
    const result = await projectClient(projectRef).signIn.email({ email, password, callbackURL: next })
    if (result.error) {
      setPending(null)
      setError(authErrorMessage(result.error))
      if (result.error.code === "EMAIL_NOT_VERIFIED") setUnverified(email)
      return
    }
    // The client follows { redirect: true, url } itself; the button stays busy while the browser leaves.
    if (!result.data?.redirect) window.location.assign(next)
  }

  async function sendLink(email: string) {
    setPending("link")
    reset()
    if (!(await ensureFreshSignature(projectRef))) return
    const result = await projectClient(projectRef).signIn.magicLink({
      email,
      callbackURL: next,
      newUserCallbackURL: next,
      errorCallbackURL: next,
    })
    setPending(null)
    if (result.error) return setError(authErrorMessage(result.error))
    // The answer is the same whether or not the email has an account: the link creates one.
    setLinkSentTo(email)
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const email = String(data.get("email") ?? "")
    if (passwordEnabled) void signInWithPassword(email, String(data.get("password") ?? ""))
    else void sendLink(email)
  }

  /** "Email me a sign-in link" next to the password form: only the email has to be filled in. */
  function onSendLink() {
    const input = form.current?.elements.namedItem("email")
    if (!(input instanceof HTMLInputElement) || !input.reportValidity()) return
    void sendLink(input.value)
  }

  async function resend() {
    if (!unverified) return
    setPending("resend")
    if (!(await ensureFreshSignature(projectRef))) return
    const result = await projectClient(projectRef).sendVerificationEmail({
      email: unverified,
      callbackURL: withReturnTo(projectRef, "email-verified", returnTo),
    })
    setPending(null)
    if (result.error) return setError(authErrorMessage(result.error))
    setError(null)
    setUnverified(null)
    setNotice("We sent a new link. It works for one hour.")
  }

  if (linkSentTo) {
    return (
      <AuthCard
        title="Check your email"
        description={<>We sent a sign-in link to {linkSentTo}.</>}
        logo={logo}
      >
        <p className="text-sm text-text-muted">
          Open the link on this device to sign in. It works once, for {MAGIC_LINK_MINUTES} minutes.
        </p>
        {development ? (
          <Alert title="Development">
            The link is printed in the terminal that runs the hosted auth app.
          </Alert>
        ) : null}
        <Button type="button" variant="secondary" onClick={() => setLinkSentTo(null)}>
          Use another email
        </Button>
      </AuthCard>
    )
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
            <Button type="button" variant="secondary" size="sm" onClick={resend} disabled={pending !== null}>
              Send a new link
            </Button>
          ) : null}
        </Alert>
      ) : null}
      {notice ? <Alert variant="success" title={notice} /> : null}
      {emailMethods || socialProviders.length ? (
        <div className="grid gap-4">
          {socialProviders.length ? (
            <SocialButtons
              projectRef={projectRef}
              providers={socialProviders}
              returnTo={returnTo}
              disabled={!hydrated || pending !== null}
              onError={setError}
            />
          ) : null}
          {socialProviders.length && emailMethods ? <Divider /> : null}
          {emailMethods ? (
            <form ref={form} method="post" onSubmit={onSubmit} className="grid gap-4">
              <Field label="Email">
                <Input name="email" type="email" autoComplete="email" required />
              </Field>
              {passwordEnabled ? (
                <>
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
                </>
              ) : null}
              <Button
                type="submit"
                loading={pending === (passwordEnabled ? "password" : "link")}
                disabled={!hydrated || pending !== null}
              >
                {passwordEnabled ? "Continue" : "Email me a sign-in link"}
              </Button>
              {passwordEnabled && magicLinkEnabled ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={onSendLink}
                  loading={pending === "link"}
                  disabled={!hydrated || pending !== null}
                >
                  Email me a sign-in link
                </Button>
              ) : null}
            </form>
          ) : null}
        </div>
      ) : (
        <Alert title="Sign-in is not available yet">
          This project's sign-in methods are coming soon. Try again later.
        </Alert>
      )}
    </AuthCard>
  )
}
