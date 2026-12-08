import { describe, expect, it } from "vitest"
import { handleProjectRequest } from "./http.ts"
import type { ProjectAuth, TenantRuntime } from "./project-auth.ts"

const REF = "p_abcdef1234"

/** A runtime with one project whose instance answers every request with `response()`. */
function fakeRuntime(response: () => Response) {
  const calls: string[] = []
  const tenant = {
    auth: {
      handler: async (request: Request) => {
        calls.push(new URL(request.url).pathname)
        return response()
      },
    },
  } as unknown as ProjectAuth
  const runtime = {
    projectAuth: async (ref: string) => (ref === REF ? tenant : null),
    size: 1,
  } as TenantRuntime
  return { runtime, calls }
}

const request = (path: string, init?: RequestInit) => new Request(`https://auth.example.test${path}`, init)

describe("handleProjectRequest", () => {
  it("passes requests to the project's instance and reports timings", async () => {
    const { runtime, calls } = fakeRuntime(() => {
      const headers = new Headers({ location: "/next" })
      headers.append("set-cookie", "a=1; Path=/p/x")
      headers.append("set-cookie", "b=2; Path=/p/x")
      return new Response(null, { status: 302, headers })
    })
    const first = await handleProjectRequest(
      runtime,
      request(`/p/${REF}/sign-in/email`, { method: "POST" }),
      REF,
    )
    expect(first.status).toBe(302)
    expect(first.headers.get("location")).toBe("/next")
    expect(first.headers.getSetCookie()).toEqual(["a=1; Path=/p/x", "b=2; Path=/p/x"])
    expect(first.headers.get("server-timing")).toMatch(/^tenant;desc="build";dur=[\d.]+, auth;dur=[\d.]+$/)

    const second = await handleProjectRequest(runtime, request(`/p/${REF}/get-session`), REF)
    expect(second.headers.get("server-timing")).toMatch(/^tenant;desc="cache";/)
    expect(calls).toEqual([`/p/${REF}/sign-in/email`, `/p/${REF}/get-session`])
  })

  it("answers 404 for malformed refs and unknown projects", async () => {
    const { runtime, calls } = fakeRuntime(() => new Response("ok"))
    expect((await handleProjectRequest(runtime, request("/p/../x"), "../x")).status).toBe(404)
    expect(
      (await handleProjectRequest(runtime, request("/p/p_unknown123/jwks"), "p_unknown123")).status,
    ).toBe(404)
    expect(calls).toEqual([])
  })

  it.each([
    "/oauth2/register",
    "/oauth2/register/",
    "//oauth2//register",
    "/OAuth2/Register",
    "/oauth2%2Fregister",
  ])("never serves client registration over HTTP (%s)", async (path) => {
    const { runtime, calls } = fakeRuntime(() => new Response("registered", { status: 201 }))
    const response = await handleProjectRequest(runtime, request(`/p/${REF}${path}`, { method: "POST" }), REF)
    expect(response.status).toBe(404)
    expect(calls).toEqual([])
  })

  /** An HTML page as the provider writes it, with the cookies it sets. */
  const providerPage =
    (body: string, status = 200) =>
    () => {
      const headers = new Headers({ "content-type": "text/html; charset=utf-8" })
      headers.append("set-cookie", "ezauth.session_token=; Max-Age=0; Path=/")
      headers.append(
        "set-cookie",
        `ezauth.session_token.logout_confirmation=x; Path=/p/${REF}/oauth2/end-session/confirm`,
      )
      return new Response(`<!doctype html><html><body><main>${body}</main></body></html>`, {
        status,
        headers,
      })
    }

  it.each([
    [
      "/oauth2/end-session",
      '<form method="post" data-oidc-logout-confirmation action="x"></form>',
      200,
      "confirm-sign-out",
    ],
    ["/oauth2/end-session", '<p data-oidc-logout-state="logged-out">Logged out.</p>', 200, "signed-out"],
    [
      "/oauth2/end-session/confirm",
      '<p data-oidc-logout-state="logged-out">Logged out. The requested post-logout redirect was not registered.</p>',
      200,
      "signed-out?unregistered=1",
    ],
    [
      "/oauth2/end-session/confirm",
      '<p data-oidc-logout-state="error">The logout confirmation is invalid or expired</p>',
      400,
      "signed-out?error=expired",
    ],
    [
      "/oauth2/end-session",
      '<p data-oidc-logout-state="error">The id_token_hint is invalid</p>',
      401,
      "signed-out?error=invalid",
    ],
  ])("sends the provider's logout page on %s to the hosted page %#", async (path, body, status, page) => {
    const { runtime } = fakeRuntime(providerPage(body, status))
    const response = await handleProjectRequest(runtime, request(`/p/${REF}${path}`), REF)
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe(`/p/${REF}/${page}`)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.getSetCookie()).toHaveLength(2)
    expect(await response.text()).toBe("")
  })

  it("leaves other logout answers and other routes' pages as they are", async () => {
    const marker = '<p data-oidc-logout-state="logged-out">Logged out.</p>'
    const html = fakeRuntime(providerPage(marker)).runtime
    expect((await handleProjectRequest(html, request(`/p/${REF}/oauth2/authorize`), REF)).status).toBe(200)
    const redirect = fakeRuntime(
      () => new Response(null, { status: 302, headers: { location: "https://app.test/" } }),
    )
    const followed = await handleProjectRequest(
      redirect.runtime,
      request(`/p/${REF}/oauth2/end-session`),
      REF,
    )
    expect(followed.status).toBe(302)
    expect(followed.headers.get("location")).toBe("https://app.test/")
    const json = fakeRuntime(() => Response.json({ error: "invalid_token" }, { status: 401 }))
    const refused = await handleProjectRequest(json.runtime, request(`/p/${REF}/oauth2/end-session`), REF)
    expect(refused.status).toBe(401)
    expect(await refused.json()).toEqual({ error: "invalid_token" })
  })
})
