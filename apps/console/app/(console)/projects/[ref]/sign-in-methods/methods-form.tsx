"use client"

import { Alert, Button, Card, CardContent, Switch } from "@ezauth/ui"
import { type FormEvent, startTransition, useActionState, useId, useState } from "react"
import {
  type Method,
  type Methods,
  providerNames,
  type SocialProvider,
} from "../../../../../lib/sign-in-settings"
import { type SettingsState, saveMethodsAction } from "../../settings-actions"

const rows: Array<{ method: Method; label: string; help: string }> = [
  {
    method: "password",
    label: "Email and password",
    help: "Users sign up with an email address and a password, and verify the address before signing in.",
  },
  { method: "magicLink", label: "Magic link", help: "Users get a one-time sign-in link by email." },
  { method: "github", label: "GitHub", help: "“Continue with GitHub”, through your GitHub OAuth app." },
  { method: "google", label: "Google", help: "“Continue with Google”, through your Google OAuth client." },
]

const isSocial = (method: Method): method is SocialProvider => method === "github" || method === "google"

export function MethodsForm({
  projectRef,
  methods,
  connected,
  version,
}: {
  projectRef: string
  methods: Methods
  connected: Record<SocialProvider, boolean>
  /** The project's config version: the switches start again from the saved values after every save. */
  version: number
}) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(
    saveMethodsAction.bind(null, projectRef),
    {},
  )
  // Submitted by hand rather than through <form action>: React resets a form after its action, and the
  // switches answer a reset by going back to their first values, so a save after an error would send those.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    startTransition(() => action(form))
  }
  return (
    <Card className="max-w-3xl">
      <CardContent className="p-6">
        <form onSubmit={submit} className="grid gap-4">
          {state.error ? <Alert variant="danger">{state.error}</Alert> : null}
          {state.saved && !pending ? <Alert variant="success">{state.saved}</Alert> : null}
          <MethodSwitches key={version} methods={methods} connected={connected} />
          <div>
            <Button type="submit" loading={pending}>
              Save sign-in methods
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

/**
 * One switch per method. The form sends a hidden "on" for each method that is on, so what is sent is
 * always what the switches show.
 */
function MethodSwitches({
  methods,
  connected,
}: {
  methods: Methods
  connected: Record<SocialProvider, boolean>
}) {
  const [on, setOn] = useState(methods)
  const id = useId()
  return (
    <ul className="grid divide-y divide-border">
      {rows.map(({ method, label, help }) => {
        const locked = isSocial(method) && !connected[method]
        const checked = on[method] && !locked
        return (
          <li key={method} className="flex items-start justify-between gap-6 py-4 first:pt-0">
            <div className="grid gap-0.5">
              <label htmlFor={`${id}-${method}`} className="text-sm font-medium">
                {label}
              </label>
              <p id={`${id}-${method}-help`} className="text-sm text-text-muted">
                {locked
                  ? `Save your ${providerNames[method as SocialProvider]} credentials below first.`
                  : help}
              </p>
            </div>
            <Switch
              id={`${id}-${method}`}
              aria-describedby={`${id}-${method}-help`}
              checked={checked}
              disabled={locked}
              onCheckedChange={(value) => setOn((current) => ({ ...current, [method]: value }))}
              className="mt-0.5"
            />
            {checked ? <input type="hidden" name={method} value="on" /> : null}
          </li>
        )
      })}
    </ul>
  )
}
