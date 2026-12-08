/**
 * The application's authorization request as the hosted pages carry it (Roadmap 4.2, ADR 017). Pure
 * functions for the server and the browser: no protocol logic, only where to send the user next. Every
 * address built here is the project's own `/oauth2/authorize` endpoint, which checks the request again
 * (client, redirect URI, PKCE) before it sends anyone anywhere.
 *
 * - `sign-in` and `consent` receive the request signed by the provider (`sig`, `exp`, ...). Their forms
 *   send it back as `oauth_query` (the provider's client plugin does that), and the provider continues
 *   the authorization once the user is signed in.
 * - The other pages carry `return_to`: the original request at the authorize endpoint, without the
 *   signature. Emailed links (verification, reset) use it too, so they keep working after the signature
 *   has run out.
 */

/** Parameters the provider adds when it signs an authorization request for the hosted pages. */
const SIGNING_PARAMS = ["sig", "exp", "ba_iat", "ba_param", "ba_pl"]

export const pagePath = (ref: string, page: string) => `/p/${ref}/${page}`

/** Whether the page was opened by the provider with a signed authorization request. */
export function isSignedRequest(params: URLSearchParams): boolean {
  return params.has("sig") && params.has("client_id")
}

/** When the signature runs out, in milliseconds since the epoch, or null when there is none. */
export function signatureExpiry(params: URLSearchParams): number | null {
  const exp = Number(params.get("exp"))
  return Number.isFinite(exp) && exp > 0 ? exp * 1000 : null
}

export interface AuthorizeOptions {
  /**
   * The user has just been authenticated by an emailed link (a new session): `prompt=login`, `prompt=create`
   * and `max_age` are satisfied, so they are removed, as the provider itself does after a sign-in.
   * Otherwise the provider would send the user back to the sign-in page.
   */
  freshSession?: boolean
}

/** The application's original request at the project's authorize endpoint, without the signature. */
export function authorizePath(ref: string, params: URLSearchParams, options: AuthorizeOptions = {}) {
  const query = new URLSearchParams(params)
  for (const name of SIGNING_PARAMS) query.delete(name)
  if (options.freshSession) {
    const prompt = (query.get("prompt") ?? "")
      .split(" ")
      .filter((value) => value && value !== "login" && value !== "create")
    if (prompt.length) query.set("prompt", prompt.join(" "))
    else query.delete("prompt")
    query.delete("max_age")
  }
  return `${pagePath(ref, "oauth2/authorize")}?${query}`
}

const BASE = "https://hosted.invalid"

/**
 * A `return_to` value, accepted only when it is the project's own authorize endpoint with a client ID, so
 * it can never send the user to another site or another project. Returns the normalized path, or null.
 */
export function safeReturnTo(ref: string, value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return null
  let url: URL
  try {
    url = new URL(value, BASE)
  } catch {
    return null
  }
  if (url.origin !== BASE || url.pathname !== pagePath(ref, "oauth2/authorize")) return null
  if (!url.searchParams.get("client_id")) return null
  return `${url.pathname}${url.search}`
}

/** The query of a `return_to` path (for the client ID, or to resume with a fresh session). */
export const returnToParams = (returnTo: string) => new URL(returnTo, BASE).searchParams

/** `page`, carrying `return_to` when there is one. */
export function withReturnTo(
  ref: string,
  page: string,
  returnTo: string | null,
  extra?: Record<string, string>,
) {
  const query = new URLSearchParams(extra)
  if (returnTo) query.set("return_to", returnTo)
  const search = query.toString()
  return `${pagePath(ref, page)}${search ? `?${search}` : ""}`
}

/** The page searchParams Next.js hands a page, as URLSearchParams (repeated values kept). */
export function toSearchParams(raw: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(raw)) {
    if (Array.isArray(value)) for (const item of value) params.append(key, item)
    else if (value !== undefined) params.append(key, value)
  }
  return params
}
