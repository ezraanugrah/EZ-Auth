"use client"

import { Alert, Button, Card, CardContent, CodeBlock, CopyField, Field, Input, Textarea } from "@ezauth/ui"
import Link from "next/link"
import { useActionState } from "react"
import type { Environment } from "../../../../../../lib/projects"
import { authJsCallbackPath, envSnippet } from "../../../../../../lib/snippets"
import { type ApplicationState, createApplicationAction } from "../../../actions"

const types = [
  {
    value: "web",
    label: "Web app",
    help: "Has a server that keeps a client secret: Next.js with Auth.js, or any server-side app.",
  },
  { value: "spa", label: "Single-page app", help: "Runs only in the browser: no client secret, PKCE only." },
]

export function NewApplicationForm({
  projectRef,
  environment,
  issuer,
}: {
  projectRef: string
  environment: Environment
  issuer: string
}) {
  const [state, action, pending] = useActionState<ApplicationState, FormData>(
    createApplicationAction.bind(null, projectRef),
    {},
  )

  if (state.created) {
    const { created } = state
    return (
      <Card className="max-w-2xl">
        <CardContent className="grid gap-5 p-6">
          <Alert variant="success" title={`${created.name} is registered`}>
            {created.clientSecret
              ? "Copy the client secret now. It is stored only as a hash and will not be shown again."
              : "Single-page apps have no client secret: they sign in with PKCE."}
          </Alert>
          <CopyField label="Client ID" value={created.clientId} />
          {created.clientSecret ? <CopyField label="Client secret" value={created.clientSecret} /> : null}
          <CodeBlock title=".env.local" code={envSnippet(issuer, created.clientId, created.clientSecret)} />
          <div>
            <Button asChild>
              <Link href={`/projects/${projectRef}`}>I&apos;ve saved it, back to the project</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  const origin = environment === "development" ? "http://localhost:3000" : "https://your-app.vercel.app"
  const example = `${origin}${authJsCallbackPath}`
  return (
    <Card className="max-w-2xl">
      <CardContent className="p-6">
        <form action={action} className="grid gap-5">
          {state.error ? <Alert variant="danger">{state.error}</Alert> : null}
          <Field label="Application name" help="Shown to your users on the sign-in and consent pages.">
            <Input name="name" required maxLength={64} defaultValue={state.values?.name} autoComplete="off" />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Type</legend>
            {types.map((type) => (
              <label
                key={type.value}
                className="flex cursor-pointer items-start gap-3 rounded-control border border-border p-3 has-[:checked]:border-accent"
              >
                <input
                  type="radio"
                  name="type"
                  value={type.value}
                  defaultChecked={(state.values?.type ?? "web") === type.value}
                  className="mt-1 accent-[var(--accent)]"
                />
                <span className="grid gap-0.5">
                  <span className="text-sm font-medium">{type.label}</span>
                  <span className="text-sm text-text-muted">{type.help}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <Field
            label="Redirect URIs"
            help={
              <>
                One per line, matched exactly. With Auth.js: <code className="font-mono">{example}</code>.{" "}
                {environment === "development"
                  ? "Development projects also accept http://localhost."
                  : "Production projects accept https only."}
              </>
            }
          >
            <Textarea
              name="redirectUris"
              required
              rows={3}
              spellCheck={false}
              defaultValue={state.values?.redirectUris}
              placeholder={example}
              className="font-mono"
            />
          </Field>
          <Field
            label="Post-logout redirect URIs (optional)"
            help={
              <>
                Where your app may send users after signing them out of EZ Auth (RP-initiated logout), for
                example <code className="font-mono">{origin}/</code>. One per line, matched exactly. Leave
                empty if your app signs users out only on its own side.
              </>
            }
          >
            <Textarea
              name="postLogoutRedirectUris"
              rows={2}
              spellCheck={false}
              defaultValue={state.values?.postLogoutRedirectUris}
              placeholder={`${origin}/`}
              className="font-mono"
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" loading={pending}>
              Create application
            </Button>
            <Button asChild variant="ghost">
              <Link href={`/projects/${projectRef}`}>Cancel</Link>
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
