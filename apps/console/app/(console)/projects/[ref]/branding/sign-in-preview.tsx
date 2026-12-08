"use client"

import {
  AuthCard,
  Button,
  brandVariables,
  cn,
  Divider,
  Field,
  Input,
  PasswordInput,
  SocialButton,
} from "@ezauth/ui"
import type { CSSProperties } from "react"
import type { Methods, Theme } from "../../../../../lib/sign-in-settings"

/**
 * What the hosted sign-in page will look like with these settings (the page itself comes with Roadmap
 * 4.2). Inert: nothing in it can be focused or clicked, and screen readers skip it.
 */
export function SignInPreview({
  projectName,
  logoUrl,
  color,
  theme,
  methods,
}: {
  projectName: string
  /** Only a URL that passed the rules. */
  logoUrl: string | null
  /** Only a readable color; otherwise the EZ Auth accent. */
  color: string | null
  theme: Theme
  methods: Methods
}) {
  const social = methods.github || methods.google
  const email = methods.password || methods.magicLink
  return (
    <div
      inert
      data-testid="sign-in-preview"
      className={cn(
        "rounded-card border border-border bg-surface px-2 py-8 text-text",
        theme === "light" && "light",
        theme === "dark" && "dark",
      )}
      style={brandVariables(color) as CSSProperties | undefined}
    >
      <AuthCard
        title={`Sign in to ${projectName}`}
        description="to continue to your app"
        logo={
          logoUrl ? (
            // biome-ignore lint/performance/noImgElement: a developer's logo on any host; never optimised or fetched by the server.
            <img
              src={logoUrl}
              alt={`${projectName} logo`}
              referrerPolicy="no-referrer"
              className="size-10 object-contain"
            />
          ) : undefined
        }
        footer={methods.password ? "No account? Sign up" : undefined}
      >
        <div className="grid gap-4">
          {social ? (
            <div className="grid gap-3">
              {methods.github ? <SocialButton provider="github" /> : null}
              {methods.google ? <SocialButton provider="google" /> : null}
            </div>
          ) : null}
          {social && email ? <Divider /> : null}
          {email ? (
            <div className="grid gap-4">
              <Field label="Email">
                <Input type="email" autoComplete="off" />
              </Field>
              {methods.password ? (
                <Field label="Password">
                  <PasswordInput autoComplete="off" />
                </Field>
              ) : null}
              <Button className="w-full">{methods.password ? "Continue" : "Email me a sign-in link"}</Button>
              {methods.password && methods.magicLink ? (
                <Button variant="secondary" className="w-full">
                  Email me a sign-in link
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </AuthCard>
    </div>
  )
}
