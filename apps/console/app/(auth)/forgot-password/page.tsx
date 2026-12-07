import type { Metadata } from "next"
import { authConfigured } from "../../../lib/server"
import { NotConfigured } from "../not-configured"
import { ForgotPasswordForm } from "./forgot-password-form"

export const metadata: Metadata = { title: "Reset your password" }

// Decided per request: whether sign-in is configured can change without a rebuild.
export const dynamic = "force-dynamic"

export default function ForgotPasswordPage() {
  if (!authConfigured()) return <NotConfigured />
  return <ForgotPasswordForm development={process.env.NODE_ENV !== "production"} />
}
