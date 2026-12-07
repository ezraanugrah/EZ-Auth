"use client"

import { Alert, Button, Card, CardContent, Field, Input } from "@ezauth/ui"
import Link from "next/link"
import { useActionState } from "react"
import { createProjectAction, type FormState } from "../actions"

const environments = [
  {
    value: "development",
    label: "Development",
    help: "Also allows http://localhost redirect URIs, for testing your app locally.",
  },
  { value: "production", label: "Production", help: "HTTPS redirect URIs only." },
]

export function NewProjectForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createProjectAction, {})
  return (
    <Card className="max-w-xl">
      <CardContent className="p-6">
        <form action={action} className="grid gap-5">
          {state.error ? <Alert variant="danger">{state.error}</Alert> : null}
          <Field label="Project name" help="Shown on the sign-in page, for example the name of your app.">
            <Input name="name" required maxLength={64} defaultValue={state.values?.name} autoComplete="off" />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Environment</legend>
            {environments.map((env) => (
              <label
                key={env.value}
                className="flex cursor-pointer items-start gap-3 rounded-control border border-border p-3 has-[:checked]:border-accent"
              >
                <input
                  type="radio"
                  name="environment"
                  value={env.value}
                  defaultChecked={(state.values?.environment ?? "development") === env.value}
                  className="mt-1 accent-[var(--accent)]"
                />
                <span className="grid gap-0.5">
                  <span className="text-sm font-medium">{env.label}</span>
                  <span className="text-sm text-text-muted">{env.help}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="flex gap-2">
            <Button type="submit" loading={pending}>
              Create project
            </Button>
            <Button asChild variant="ghost">
              <Link href="/projects">Cancel</Link>
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
