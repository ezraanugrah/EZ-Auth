import { Alert, AuthCard, Button } from "@ezauth/ui"
import type { Metadata } from "next"
import Link from "next/link"
import { authErrorMessage } from "../../../lib/auth-messages"
import { authConfigured } from "../../../lib/server"
import { NotConfigured } from "../not-configured"
import { ResetPasswordForm } from "./reset-password-form"

export const metadata: Metadata = { title: "Choose a new password" }

type Props = { searchParams: Promise<{ token?: string | string[]; error?: string | string[] }> }

export default async function ResetPasswordPage({ searchParams }: Props) {
  if (!authConfigured()) return <NotConfigured />
  const { token, error } = await searchParams
  if (typeof token === "string" && token && !error) return <ResetPasswordForm token={token} />
  return (
    <AuthCard title="Choose a new password">
      <Alert variant="danger" title={authErrorMessage(typeof error === "string" ? error : "INVALID_TOKEN")} />
      <Button asChild variant="secondary">
        <Link href="/forgot-password">Get a new link</Link>
      </Button>
    </AuthCard>
  )
}
