import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { consolePaths } from "../../../lib/auth"
import { authConfigured, getSession, githubEnabled } from "../../../lib/server"
import { NotConfigured } from "../not-configured"
import { SignInForm } from "./sign-in-form"

export const metadata: Metadata = { title: "Sign in" }

type Props = { searchParams: Promise<{ error?: string | string[] }> }

export default async function SignInPage({ searchParams }: Props) {
  if (!authConfigured()) return <NotConfigured />
  if (await getSession()) redirect(consolePaths.afterSignIn)
  const { error } = await searchParams
  return <SignInForm github={githubEnabled()} initialError={typeof error === "string" ? error : undefined} />
}
