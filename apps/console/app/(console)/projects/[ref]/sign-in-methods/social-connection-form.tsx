"use client"

import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CopyField,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  Field,
  Input,
  PasswordInput,
} from "@ezauth/ui"
import { useActionState, useId, useState } from "react"
import { providerNames, type SocialProvider } from "../../../../../lib/sign-in-settings"
import { removeSocialAction, type SettingsState, saveSocialAction } from "../../settings-actions"

const guides: Record<SocialProvider, { create: string; href: string; callbackLabel: string }> = {
  github: {
    create: "Create an OAuth app in GitHub (Settings → Developer settings → OAuth Apps)",
    href: "https://github.com/settings/applications/new",
    callbackLabel: "Authorization callback URL",
  },
  google: {
    create:
      "Create an OAuth client ID of type “Web application” in Google Cloud (APIs & Services → Credentials)",
    href: "https://console.cloud.google.com/apis/credentials",
    callbackLabel: "Authorized redirect URI",
  },
}

export function SocialConnectionForm({
  projectRef,
  provider,
  connection,
  callbackUrl,
  ready,
  version,
}: {
  projectRef: string
  provider: SocialProvider
  /** The saved client ID and the date it was saved (formatted on the server), never the secret. */
  connection: { clientId: string; savedOn: string } | null
  callbackUrl: string
  /** False without EZAUTH_ENCRYPTION_KEYS: nothing can be saved. */
  ready: boolean
  version: number
}) {
  const name = providerNames[provider]
  const guide = guides[provider]
  const [state, action, pending] = useActionState<SettingsState, FormData>(
    saveSocialAction.bind(null, projectRef, provider),
    {},
  )
  const formId = useId()

  return (
    <Card>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">{name}</h3>
          <Badge variant={connection ? "success" : "neutral"}>{connection ? "Saved" : "Not set up"}</Badge>
        </div>
        <p className="text-sm text-text-muted">
          <a
            href={guide.href}
            target="_blank"
            rel="noreferrer"
            className="text-text underline underline-offset-2"
          >
            {guide.create}
          </a>{" "}
          and paste this as its {guide.callbackLabel}:
        </p>
        <CopyField label={guide.callbackLabel} value={callbackUrl} />

        <form id={formId} action={action} className="grid gap-4">
          {state.error ? <Alert variant="danger">{state.error}</Alert> : null}
          {state.saved && !pending ? <Alert variant="success">{state.saved}</Alert> : null}
          <fieldset disabled={!ready} className="grid gap-4">
            <legend className="sr-only">{name} credentials</legend>
            <Field label={`${name} client ID`}>
              <Input
                key={version}
                name="clientId"
                required
                maxLength={256}
                autoComplete="off"
                spellCheck={false}
                defaultValue={state.values?.clientId ?? connection?.clientId ?? ""}
                className="font-mono"
              />
            </Field>
            <Field
              label={`${name} client secret`}
              help={
                connection
                  ? `Saved and encrypted on ${connection.savedOn}. Leave empty to keep it, or enter a new one to replace it.`
                  : "Encrypted before it is stored, and never shown again."
              }
            >
              <PasswordInput
                name="clientSecret"
                required={!connection}
                maxLength={512}
                autoComplete="off"
                spellCheck={false}
                placeholder={connection ? "••••••••••••" : undefined}
                className="font-mono"
              />
            </Field>
          </fieldset>
        </form>
        {/* Outside the form: the removal dialog has a form of its own. */}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" form={formId} loading={pending} disabled={!ready}>
            Save {name} credentials
          </Button>
          {connection ? <RemoveConnection projectRef={projectRef} provider={provider} /> : null}
        </div>
      </CardContent>
    </Card>
  )
}

/** Removing credentials turns the provider off: it asks first. */
function RemoveConnection({ projectRef, provider }: { projectRef: string; provider: SocialProvider }) {
  const name = providerNames[provider]
  const [open, setOpen] = useState(false)
  const [state, action, pending] = useActionState<SettingsState, FormData>(
    async (previous: SettingsState, form: FormData) => {
      const result = await removeSocialAction(projectRef, provider, previous, form)
      if (!result.error) setOpen(false)
      return result
    },
    {},
  )
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost">Remove</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Remove the {name} credentials?</DialogTitle>
        <DialogDescription>
          {name} sign-in will be turned off for this project. Users who signed in with {name} cannot do so
          again until you add credentials.
        </DialogDescription>
        {state.error ? <Alert variant="danger">{state.error}</Alert> : null}
        <form action={action}>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="destructive" loading={pending}>
              Remove {name}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
