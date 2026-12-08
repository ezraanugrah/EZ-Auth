"use client"

/**
 * The hosted pages' browser side: a Better Auth client for one project's API (`/p/<ref>`), with the OAuth
 * provider's client plugin, which adds the page's signed authorization request to every form it sends, and
 * the magic link client.
 */
import { oauthProviderClient } from "@better-auth/oauth-provider/client"
import { createAuthClient } from "better-auth/client"
import { magicLinkClient } from "better-auth/client/plugins"
import { authorizePath, isSignedRequest, signatureExpiry } from "./oauth-request"

const clients = new Map<string, ReturnType<typeof makeClient>>()

function makeClient(ref: string) {
  return createAuthClient({
    baseURL: `${window.location.origin}/p/${ref}`,
    // The magic link endpoints exist only in projects that turn magic links on.
    plugins: [oauthProviderClient(), magicLinkClient()],
  })
}

export function projectClient(ref: string) {
  let client = clients.get(ref)
  if (!client) {
    client = makeClient(ref)
    clients.set(ref, client)
  }
  return client
}

/** How close to its expiry a signature is renewed before a form is sent. */
const RENEW_MARGIN_MS = 15_000

/**
 * The provider's signature on the page's authorization request lasts as long as an authorization code
 * (60 s, Security §2). Before a form is sent, a signature that is about to run out is renewed: the page
 * asks the authorize endpoint again, as JSON, and puts the fresh signed request in its address.
 *
 * Returns false when the browser is leaving instead: the user turned out to be signed in already (the
 * provider answered with the application's redirect URI) or the request is no longer valid (the provider
 * shows why).
 */
export async function ensureFreshSignature(ref: string): Promise<boolean> {
  const params = new URLSearchParams(window.location.search)
  if (!isSignedRequest(params)) return true
  const expiry = signatureExpiry(params)
  if (expiry !== null && expiry - Date.now() > RENEW_MARGIN_MS) return true

  const authorize = authorizePath(ref, params)
  const response = await fetch(authorize, {
    headers: { accept: "application/json" },
    credentials: "same-origin",
  })
  const answer = (await response.json().catch(() => null)) as { url?: unknown } | null
  if (!response.ok || typeof answer?.url !== "string") {
    window.location.assign(authorize)
    return false
  }
  const next = new URL(answer.url, window.location.origin)
  // Still this page: only the signature changed. Anywhere else (the application, another page): go there.
  if (next.origin === window.location.origin && next.pathname === window.location.pathname) {
    window.history.replaceState(null, "", `${next.pathname}${next.search}`)
    return true
  }
  window.location.assign(next.href)
  return false
}
