import { describe, expect, it } from "vitest"
import { parseEnv, secretString, z } from "./index.ts"

describe("parseEnv", () => {
  it("returns typed values", () => {
    const env = parseEnv({ PORT: z.coerce.number() }, { PORT: "3001" })
    expect(env.PORT).toBe(3001)
  })

  it("names every invalid variable without showing its value", () => {
    const run = () =>
      parseEnv({ EZAUTH_SECRET: secretString, DATABASE_URL: z.url() }, { EZAUTH_SECRET: "short-secret" })
    expect(run).toThrow(/EZAUTH_SECRET: must be at least 32 random bytes/)
    expect(run).toThrow(/DATABASE_URL/)
    expect(run).not.toThrow(/short-secret/)
  })
})
