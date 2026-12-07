import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { consolePaths } from "../../../lib/auth"
import { authConfigured, getSession, githubEnabled } from "../../../lib/server"
import { NotConfigured } from "../not-configured"
import { SignUpForm } from "./sign-up-form"

export const metadata: Metadata = { title: "Create your account" }

export default async function SignUpPage() {
  if (!authConfigured()) return <NotConfigured />
  if (await getSession()) redirect(consolePaths.afterSignIn)
  return <SignUpForm github={githubEnabled()} development={process.env.NODE_ENV !== "production"} />
}
