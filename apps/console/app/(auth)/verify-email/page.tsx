import { Alert, AuthCard, Button } from "@ezauth/ui"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { consolePaths } from "../../../lib/auth"
import { authErrorMessage } from "../../../lib/auth-messages"
import { authConfigured, getSession } from "../../../lib/server"
import { NotConfigured } from "../not-configured"

export const metadata: Metadata = { title: "Verify your email" }

type Props = { searchParams: Promise<{ error?: string | string[] }> }

/** Where verification links land: signed in on success, an explanation when the link is bad. */
export default async function VerifyEmailPage({ searchParams }: Props) {
  if (!authConfigured()) return <NotConfigured />
  const { error } = await searchParams
  if (!error && (await getSession())) redirect(consolePaths.afterSignIn)
  return (
    <AuthCard title="Verify your email">
      {error ? (
        <Alert variant="danger" title={authErrorMessage(typeof error === "string" ? error : "INVALID_TOKEN")}>
          Sign in with your email and password to get a new link.
        </Alert>
      ) : (
        <p className="text-sm text-text-muted">
          Open the link we emailed you to finish creating your account.
        </p>
      )}
      <Button asChild variant="secondary">
        <Link href="/sign-in">Back to sign in</Link>
      </Button>
    </AuthCard>
  )
}
