"use server"

import { revalidatePath } from "next/cache"
import {
  removeSocialConnection,
  saveBranding,
  saveMethods,
  saveSocialConnection,
} from "../../../lib/project-settings"
import { getProject, InputError, type ProjectSummary } from "../../../lib/projects"
import { consoleData, requireSession, secretBox } from "../../../lib/server"
import { isSocialProvider, METHODS, providerNames, type SocialProvider } from "../../../lib/sign-in-settings"

export interface SettingsState {
  error?: string
  /** A confirmation to show after saving. */
  saved?: string
  /** What was entered, so the form keeps it after an error. Never a secret. */
  values?: Record<string, string>
}

const text = (form: FormData, name: string) => {
  const value = form.get(name)
  return typeof value === "string" ? value : ""
}

const NOT_FOUND: SettingsState = { error: "This project does not exist or you cannot change it." }

/** Signs in, then loads the project through the developer's team membership (another team's: null). */
async function load(ref: string) {
  const { user } = await requireSession()
  const data = consoleData()
  return { user, data, target: await getProject(data.db, user.id, ref) }
}

/**
 * Runs a save and refreshes the page. Mistakes in what was entered come back as the form's error (null
 * means saved); anything else is thrown.
 */
async function attempt(
  target: ProjectSummary,
  page: string,
  run: () => Promise<unknown>,
  values?: Record<string, string>,
): Promise<SettingsState | null> {
  try {
    await run()
  } catch (error) {
    if (error instanceof InputError) return { error: error.message, values }
    throw error
  }
  revalidatePath(`/projects/${target.ref}/${page}`)
  return null
}

export async function saveMethodsAction(
  ref: string,
  _state: SettingsState,
  form: FormData,
): Promise<SettingsState> {
  const { user, data, target } = await load(ref)
  if (!target) return NOT_FOUND
  const input = Object.fromEntries(METHODS.map((m) => [m, text(form, m)]))
  return (
    (await attempt(target, "sign-in-methods", () => saveMethods(data.db, user, target, input))) ?? {
      saved: "Sign-in methods saved.",
    }
  )
}

export async function saveSocialAction(
  ref: string,
  provider: SocialProvider,
  _state: SettingsState,
  form: FormData,
): Promise<SettingsState> {
  if (!isSocialProvider(provider)) return NOT_FOUND
  const { user, data, target } = await load(ref)
  if (!target) return NOT_FOUND
  const box = secretBox()
  if (!box) return { error: "Social sign-in is not set up on this deployment." }
  // The client ID is kept after an error; the secret never travels back to the browser.
  const values = { clientId: text(form, "clientId") }
  const saved = { saved: `${providerNames[provider]} credentials saved.` }
  const run = () =>
    saveSocialConnection({ db: data.db, box }, user, target, provider, {
      clientId: values.clientId,
      clientSecret: text(form, "clientSecret"),
    })
  return (await attempt(target, "sign-in-methods", run, values)) ?? saved
}

export async function removeSocialAction(
  ref: string,
  provider: SocialProvider,
  _state: SettingsState,
  _form: FormData,
): Promise<SettingsState> {
  if (!isSocialProvider(provider)) return NOT_FOUND
  const { user, data, target } = await load(ref)
  if (!target) return NOT_FOUND
  const name = providerNames[provider]
  const run = () => removeSocialConnection(data.db, user, target, provider)
  return (
    (await attempt(target, "sign-in-methods", run)) ?? {
      saved: `${name} credentials removed and ${name} sign-in turned off.`,
    }
  )
}

export async function saveBrandingAction(
  ref: string,
  _state: SettingsState,
  form: FormData,
): Promise<SettingsState> {
  const { user, data, target } = await load(ref)
  if (!target) return NOT_FOUND
  const values = { logoUrl: text(form, "logoUrl"), color: text(form, "color"), theme: text(form, "theme") }
  const run = () => saveBranding(data.db, user, target, values)
  return (await attempt(target, "branding", run, values)) ?? { saved: "Branding saved." }
}
