import { describe, expect, it } from "vitest"
import {
  createApiKey,
  createSecretBox,
  deriveSecret,
  hashToken,
  newId,
  randomToken,
  safeEqual,
} from "./index.ts"

const key = (byte: number) => Buffer.alloc(32, byte).toString("base64url")

describe("tokens", () => {
  it("are random, 256-bit by default, base64url", () => {
    const a = randomToken()
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(randomToken()).not.toBe(a)
  })

  it("hash deterministically and compare in constant time", () => {
    expect(hashToken("abc")).toBe(hashToken("abc"))
    expect(hashToken("abc")).not.toBe(hashToken("abd"))
    expect(safeEqual("same", "same")).toBe(true)
    expect(safeEqual("same", "diff")).toBe(false)
    expect(safeEqual("short", "longer")).toBe(false)
  })
})

describe("deriveSecret", () => {
  it("gives each project and purpose its own secret", () => {
    const master = randomToken()
    const a = deriveSecret(master, "project-a", "better-auth-secret:v1")
    expect(a).toBe(deriveSecret(master, "project-a", "better-auth-secret:v1"))
    expect(a).not.toBe(deriveSecret(master, "project-b", "better-auth-secret:v1"))
    expect(a).not.toBe(deriveSecret(master, "project-a", "other-purpose:v1"))
    expect(Buffer.from(a, "base64url")).toHaveLength(32)
  })
})

describe("createSecretBox", () => {
  it("round-trips and hides the plaintext", async () => {
    const box = createSecretBox(`k1:${key(1)}`)
    const jwe = await box.encrypt("github-client-secret")
    expect(jwe).not.toContain("github-client-secret")
    expect(jwe.split(".")).toHaveLength(5)
    expect(await box.decrypt(jwe)).toBe("github-client-secret")
  })

  it("keeps old values readable after a rotation and encrypts new ones with the newest key", async () => {
    const before = await createSecretBox(`k1:${key(1)}`).encrypt("old")
    const rotated = createSecretBox(`k2:${key(2)}, k1:${key(1)}`)
    expect(await rotated.decrypt(before)).toBe("old")
    const after = await rotated.encrypt("new")
    expect(rotated.keyId).toBe("k2")
    await expect(createSecretBox(`k1:${key(1)}`).decrypt(after)).rejects.toThrow()
  })

  it("refuses tampered values and malformed keys", async () => {
    const box = createSecretBox(`k1:${key(1)}`)
    const jwe = await box.encrypt("secret")
    const parts = jwe.split(".")
    parts[3] = `${parts[3]?.slice(0, -2)}AA`
    await expect(box.decrypt(parts.join("."))).rejects.toThrow()
    expect(() => createSecretBox("k1:tooshort")).toThrow(/32 bytes/)
    expect(() => createSecretBox("")).toThrow(/At least one/)
  })
})

describe("createApiKey", () => {
  it("is shown once and stored as a hash with a visible prefix", () => {
    const apiKey = createApiKey()
    expect(apiKey.key).toMatch(/^ez_sk_[A-Za-z0-9_-]{43}$/)
    expect(apiKey.prefix).toBe(apiKey.key.slice(0, 14))
    expect(apiKey.hash).toBe(hashToken(apiKey.key))
    expect(apiKey.hash).not.toContain(apiKey.key.slice(6))
  })
})

describe("newId", () => {
  it("returns unique UUIDv7 strings ordered by the millisecond they were made in", async () => {
    const ids = Array.from({ length: 50 }, () => newId())
    for (const id of ids)
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(new Set(ids).size).toBe(ids.length)
    const earlier = newId()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(newId() > earlier).toBe(true)
  })
})
