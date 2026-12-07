import { describe, expect, it } from "vitest"
import { hashPassword, verifyPassword } from "./password.ts"

describe("password hashing", () => {
  it("hashes with Argon2id and the reviewed parameters", async () => {
    const encoded = await hashPassword("correct horse battery staple")
    expect(encoded).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
    expect(await hashPassword("correct horse battery staple")).not.toBe(encoded) // random salt
  })

  it("verifies only the right password", async () => {
    const encoded = await hashPassword("correct horse battery staple")
    expect(await verifyPassword(encoded, "correct horse battery staple")).toBe(true)
    expect(await verifyPassword(encoded, "Correct horse battery staple")).toBe(false)
  })

  it("treats a malformed hash as no match", async () => {
    expect(await verifyPassword("not-a-hash", "anything")).toBe(false)
    expect(await verifyPassword("", "anything")).toBe(false)
  })
})
