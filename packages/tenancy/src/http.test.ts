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
})
