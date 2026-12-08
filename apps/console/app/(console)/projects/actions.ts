"use server"

import { redirect } from "next/navigation"
import {
  type ApplicationType,
  createApplication,
  createProject,
  getProject,
  InputError,
} from "../../../lib/projects"
import { consoleData, requireSession } from "../../../lib/server"

export interface FormState {
  error?: string
  /** What was entered, so the form keeps it after an error. */
  values?: Record<string, string>
}

export interface ApplicationState extends FormState {
  /** Shown once: the client secret is not stored in readable form. */
  created?: { name: string; type: ApplicationType; clientId: string; clientSecret: string | null }
}

const text = (form: FormData, name: string) => {
  const value = form.get(name)
  return typeof value === "string" ? value : ""
}

export async function createProjectAction(_state: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireSession()
  const values = { name: text(form, "name"), environment: text(form, "environment") }
  let ref: string
  try {
    ref = (await createProject(consoleData().db, user, values)).ref
  } catch (error) {
    if (error instanceof InputError) return { error: error.message, values }
    throw error
  }
  redirect(`/projects/${ref}`)
}

export async function createApplicationAction(
  projectRef: string,
  _state: ApplicationState,
  form: FormData,
): Promise<ApplicationState> {
  const { user } = await requireSession()
  const data = consoleData()
  const target = await getProject(data.db, user.id, projectRef)
  if (!target) return { error: "This project does not exist or you cannot change it." }
  const values = {
    name: text(form, "name"),
    type: text(form, "type"),
    redirectUris: text(form, "redirectUris"),
    postLogoutRedirectUris: text(form, "postLogoutRedirectUris"),
  }
  try {
    const created = await createApplication(data, user, target, values)
    return { created: { name: values.name.trim(), type: values.type as ApplicationType, ...created } }
  } catch (error) {
    if (error instanceof InputError) return { error: error.message, values }
    throw error
  }
}
