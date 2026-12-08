/**
 * A project's sign-in methods and branding (Roadmap 3.2, ADR 016): their types and rules, shared by the
 * console (its forms and its server) and the tenant runtime that serves the hosted pages. Pure functions
 * without server dependencies (`@ezauth/tenancy/settings`), so the forms check what the server checks again.
 */
import { HEX_COLOR, isReadableBrandColor } from "@ezauth/ui/color"

export const METHODS = ["password", "magicLink", "github", "google"] as const
export type Method = (typeof METHODS)[number]
export type Methods = Record<Method, boolean>

export const SOCIAL_PROVIDERS = ["github", "google"] as const
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number]

export const providerNames: Record<SocialProvider, string> = { github: "GitHub", google: "Google" }

export const THEMES = ["auto", "light", "dark"] as const
export type Theme = (typeof THEMES)[number]

/** What the hosted pages show: no HTML, CSS or scripts from developers (Security §2). */
export interface Brand {
  logoUrl: string | null
  color: string | null
  theme: Theme
}

export const isSocialProvider = (value: unknown): value is SocialProvider =>
  value === "github" || value === "google"

/** `project_settings.methods` as stored: only `true` turns a method on. */
export function parseMethods(raw: unknown): Methods {
  const stored = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  return Object.fromEntries(METHODS.map((method) => [method, stored[method] === true])) as Methods
}

const MAX_LOGO_URL = 2000

/** Why a logo URL is refused, or null. The URL is only ever an <img> source; the server never fetches it. */
export function logoUrlProblem(value: string): string | null {
  if (value.length > MAX_LOGO_URL) return `Use a logo URL of at most ${MAX_LOGO_URL} characters.`
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return "Enter the logo's full URL, starting with https://."
  }
  if (url.protocol !== "https:") return "The logo URL must use https."
  if (url.username || url.password) return "The logo URL must not contain a user name or password."
  return null
}

/** `#RGB` or `#RRGGBB`, any case, to the stored `#rrggbb`; anything else unchanged (and refused later). */
export function normalizeColor(value: string): string {
  const color = value.trim().toLowerCase()
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(color)
  return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : color
}

/** Why a primary color is refused, or null. Button text must reach 4.5:1 on it (Design System §5). */
export function colorProblem(color: string): string | null {
  if (!HEX_COLOR.test(color)) return "Enter the color as a hex code, like #2563eb."
  if (!isReadableBrandColor(color)) {
    return "Button text would be hard to read on this color. Choose a lighter or darker one."
  }
  return null
}

/** `project_settings.brand` as stored, checked again: anything that does not pass the rules is dropped. */
export function parseBrand(raw: unknown): Brand {
  const stored = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const logoUrl =
    typeof stored.logoUrl === "string" && !logoUrlProblem(stored.logoUrl) ? stored.logoUrl : null
  const color = typeof stored.color === "string" && !colorProblem(stored.color) ? stored.color : null
  const theme = THEMES.find((theme) => theme === stored.theme) ?? "auto"
  return { logoUrl, color, theme }
}
