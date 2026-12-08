import { describe, expect, it } from "vitest"
import {
  authorizePath,
  isSignedRequest,
  returnToParams,
  safeReturnTo,
  signatureExpiry,
  toSearchParams,
  withReturnTo,
} from "./oauth-request"

const REF = "p_0123456789abcdef"
const signed = new URLSearchParams({
  response_type: "code",
  client_id: "client-1",
  redirect_uri: "https://app.example.com/callback",
  scope: "openid email",
  state: "s1",
  code_challenge: "challenge",
  code_challenge_method: "S256",
  prompt: "login consent",
  max_age: "0",
  exp: "1800000000",
  ba_iat: "1799999940000",
  ba_param: "client_id",
  sig: "signature",
})

describe("the authorization request on the hosted pages", () => {
  it("recognizes a signed request and its expiry", () => {
    expect(isSignedRequest(signed)).toBe(true)
    expect(isSignedRequest(new URLSearchParams({ client_id: "client-1" }))).toBe(false)
    expect(signatureExpiry(signed)).toBe(1_800_000_000_000)
    expect(signatureExpiry(new URLSearchParams())).toBeNull()
  })

  it("rebuilds the application's request at the authorize endpoint without the signature", () => {
    const path = authorizePath(REF, signed)
    expect(path.startsWith(`/p/${REF}/oauth2/authorize?`)).toBe(true)
    const query = returnToParams(path)
    for (const name of ["sig", "exp", "ba_iat", "ba_param"]) expect(query.has(name)).toBe(false)
    expect(query.get("redirect_uri")).toBe("https://app.example.com/callback")
    expect(query.get("scope")).toBe("openid email")
    expect(query.get("prompt")).toBe("login consent")
    expect(query.get("max_age")).toBe("0")
  })

  it("drops prompt=login, prompt=create and max_age only after a fresh sign-in", () => {
    const query = returnToParams(authorizePath(REF, signed, { freshSession: true }))
    expect(query.get("prompt")).toBe("consent")
    expect(query.has("max_age")).toBe(false)
    const create = new URLSearchParams({ client_id: "c", prompt: "create" })
    expect(returnToParams(authorizePath(REF, create, { freshSession: true })).has("prompt")).toBe(false)
  })

  it("accepts as return_to only the project's own authorize endpoint", () => {
    const path = authorizePath(REF, signed)
    expect(safeReturnTo(REF, path)).toBe(path)
    for (const value of [
      undefined,
      "",
      "https://evil.example/p/x/oauth2/authorize?client_id=c",
      "//evil.example/oauth2/authorize?client_id=c",
      `/p/p_other00000000000/oauth2/authorize?client_id=c`,
      `/p/${REF}/oauth2/authorize`,
      `/p/${REF}/oauth2/authorize?client_id=`,
      `/p/${REF}/oauth2/token?client_id=c`,
      `/p/${REF}/oauth2/authorize/../../../../evil?client_id=c`,
      `/\\evil.example/?client_id=c`,
    ]) {
      expect(safeReturnTo(REF, value), String(value)).toBeNull()
    }
  })

  it("carries return_to to the other pages", () => {
    expect(withReturnTo(REF, "sign-up", null)).toBe(`/p/${REF}/sign-up`)
    const link = withReturnTo(REF, "new-password", "/p/x/oauth2/authorize?client_id=c&state=a b")
    expect(new URL(link, "https://h.test").searchParams.get("return_to")).toBe(
      "/p/x/oauth2/authorize?client_id=c&state=a b",
    )
  })

  it("keeps repeated query values from Next.js", () => {
    expect(toSearchParams({ a: ["1", "2"], b: "3", c: undefined }).toString()).toBe("a=1&a=2&b=3")
  })
})
