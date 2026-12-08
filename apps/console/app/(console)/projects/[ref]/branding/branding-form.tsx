"use client"

import { Alert, Button, Card, CardContent, Field, HEX_COLOR, Input } from "@ezauth/ui"
import { type FormEvent, startTransition, useActionState, useState } from "react"
import {
  type Brand,
  colorProblem,
  logoUrlProblem,
  type Methods,
  normalizeColor,
  type Theme,
} from "../../../../../lib/sign-in-settings"
import { type SettingsState, saveBrandingAction } from "../../settings-actions"
import { SignInPreview } from "./sign-in-preview"

const themes: Array<{ value: Theme; label: string; help: string }> = [
  { value: "auto", label: "Auto", help: "Follows each user's light or dark system setting." },
  { value: "light", label: "Light", help: "Always light." },
  { value: "dark", label: "Dark", help: "Always dark." },
]

// The color picker's value while the text field holds no complete color: the EZ Auth accent.
const PICKER_DEFAULT = "#2563eb"

export function BrandingForm({
  projectRef,
  projectName,
  brand,
  methods,
}: {
  projectRef: string
  projectName: string
  brand: Brand
  methods: Methods
}) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(
    saveBrandingAction.bind(null, projectRef),
    {},
  )
  const [logoUrl, setLogoUrl] = useState(brand.logoUrl ?? "")
  const [color, setColor] = useState(brand.color ?? "")
  const [theme, setTheme] = useState<Theme>(brand.theme)

  // The preview and the inline hint follow the form; the server checks everything again on save.
  const candidate = normalizeColor(color)
  const complete = HEX_COLOR.test(candidate)
  const colorHint = complete ? colorProblem(candidate) : null
  const logo = logoUrl.trim()

  // Submitted by hand rather than through <form action>: React resets a form after its action, which
  // would put the theme radios back to their initial values while the preview keeps the new ones.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    startTransition(() => action(form))
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Card>
        <CardContent className="p-6">
          <form onSubmit={submit} className="grid gap-5">
            {state.error ? <Alert variant="danger">{state.error}</Alert> : null}
            {state.saved && !pending ? <Alert variant="success">{state.saved}</Alert> : null}
            <Field
              label="Logo URL"
              help="A square image over https, shown at 40 × 40 pixels. Leave empty for the EZ Auth mark."
            >
              <Input
                name="logoUrl"
                type="url"
                inputMode="url"
                value={logoUrl}
                onChange={(event) => setLogoUrl(event.target.value)}
                placeholder="https://example.com/logo.png"
                maxLength={2000}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
            <div className="flex items-start gap-3">
              <Field
                className="flex-1"
                label="Primary color"
                help="Used for buttons. Leave empty for the EZ Auth blue."
                error={colorHint}
              >
                <Input
                  name="color"
                  value={color}
                  onChange={(event) => setColor(event.target.value)}
                  placeholder={PICKER_DEFAULT}
                  maxLength={7}
                  autoComplete="off"
                  spellCheck={false}
                  className="font-mono"
                />
              </Field>
              <input
                type="color"
                aria-label="Pick the primary color"
                value={complete ? candidate : PICKER_DEFAULT}
                onChange={(event) => setColor(event.target.value)}
                className="mt-[26px] h-10 w-12 shrink-0 cursor-pointer rounded-control border border-border-strong bg-bg p-1"
              />
            </div>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Theme</legend>
              {themes.map((option) => (
                <label
                  key={option.value}
                  className="flex cursor-pointer items-start gap-3 rounded-control border border-border p-3 has-[:checked]:border-accent"
                >
                  <input
                    type="radio"
                    name="theme"
                    value={option.value}
                    checked={theme === option.value}
                    onChange={() => setTheme(option.value)}
                    className="mt-1 accent-[var(--accent)]"
                  />
                  <span className="grid gap-0.5">
                    <span className="text-sm font-medium">{option.label}</span>
                    <span className="text-sm text-text-muted">{option.help}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div>
              <Button type="submit" loading={pending}>
                Save branding
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <section aria-labelledby="preview-heading" className="grid gap-3 lg:sticky lg:top-6">
        <div className="grid gap-1">
          <h2 id="preview-heading" className="text-lg font-semibold">
            Preview
          </h2>
          <p className="text-sm text-text-muted">
            The hosted sign-in page with these settings and the sign-in methods that are on.
          </p>
        </div>
        <SignInPreview
          projectName={projectName}
          logoUrl={logo && !logoUrlProblem(logo) ? logo : null}
          color={complete && !colorHint ? candidate : null}
          theme={theme}
          methods={methods}
        />
      </section>
    </div>
  )
}
