import type { DBAdapter } from "@better-auth/core/db/adapter"
import type { BetterAuthOptions } from "better-auth"
import { describe, expect, it } from "vitest"
import { type AdapterFactory, PROJECT_FIELD, scopedAdapter, TenancyError } from "./scoped-adapter.ts"

const PROJECT = "11111111-1111-7111-8111-111111111111"
const projectClause = { field: PROJECT_FIELD, operator: "eq", value: PROJECT, connector: "AND" }

/** A fake adapter that records every call it receives. */
function recordingFactory() {
  const calls: Array<{ method: string; args: Record<string, unknown> }> = []
  const record = (method: string) => async (args: Record<string, unknown>) => {
    calls.push({ method, args })
    return method === "count" ? 0 : null
  }
  const methods = [
    "create",
    "findOne",
    "findMany",
    "count",
    "update",
    "updateMany",
    "delete",
    "deleteMany",
    "consumeOne",
    "incrementOne",
  ]
  const base: Record<string, unknown> = {
    id: "fake",
    options: { adapterConfig: { adapterId: "fake" } },
    createSchema: async () => ({ code: "", path: "" }),
    // A method Better Auth might add one day: the scoped adapter must refuse it.
    rawQuery: async () => [],
  }
  for (const method of methods) base[method] = record(method)
  base.transaction = async (callback: (trx: unknown) => Promise<unknown>) => callback(base)
  const factory: AdapterFactory = () => base as unknown as DBAdapter
  return { factory, calls }
}

const build = () => {
  const { factory, calls } = recordingFactory()
  const adapter = scopedAdapter(factory, PROJECT)({} as BetterAuthOptions) as unknown as Record<
    string,
    (args?: unknown) => Promise<unknown>
  >
  return { adapter, calls }
}

describe("scopedAdapter", () => {
  it("refuses an empty project id", () => {
    expect(() => scopedAdapter(recordingFactory().factory, "")).toThrow(TenancyError)
  })

  it("writes the project id on create", async () => {
    const { adapter, calls } = build()
    await adapter.create?.({ model: "user", data: { email: "a@example.com" } })
    expect(calls).toEqual([
      {
        method: "create",
        args: { model: "user", data: { email: "a@example.com", [PROJECT_FIELD]: PROJECT } },
      },
    ])
  })

  it("refuses data that already names a project", async () => {
    const { adapter, calls } = build()
    expect(() =>
      adapter.create?.({ model: "user", data: { email: "a@example.com", projectId: "other" } }),
    ).toThrow(TenancyError)
    expect(calls).toEqual([])
  })

  it.each([
    "findOne",
    "findMany",
    "count",
    "update",
    "updateMany",
    "delete",
    "deleteMany",
    "consumeOne",
    "incrementOne",
  ])("adds the project condition to %s", async (method) => {
    const { adapter, calls } = build()
    const where = [{ field: "email", operator: "eq", value: "a@example.com", connector: "OR" }]
    await adapter[method]?.({ model: "user", where })
    expect(calls[0]?.args.where).toEqual([...where, projectClause])
  })

  it("adds the project condition when there is no where clause", async () => {
    const { adapter, calls } = build()
    await adapter.findMany?.({ model: "session" })
    expect(calls[0]?.args.where).toEqual([projectClause])
  })

  it("refuses a caller's own project condition", async () => {
    const { adapter, calls } = build()
    expect(() =>
      adapter.findOne?.({ model: "user", where: [{ field: PROJECT_FIELD, operator: "eq", value: "other" }] }),
    ).toThrow(TenancyError)
    expect(calls).toEqual([])
  })

  it("refuses updates that change the project id", async () => {
    const { adapter, calls } = build()
    expect(() =>
      adapter.update?.({
        model: "user",
        where: [{ field: "id", value: "u1" }],
        update: { projectId: "other" },
      }),
    ).toThrow(TenancyError)
    expect(calls).toEqual([])
  })

  it("scopes the adapter handed to a transaction", async () => {
    const { adapter, calls } = build()
    await adapter.transaction?.(async (trx: unknown) => {
      const scoped = trx as Record<string, (args: unknown) => Promise<unknown>>
      await scoped.create?.({ model: "session", data: { token: "t" } })
      await scoped.deleteMany?.({ model: "session", where: [] })
    })
    expect(calls.map((call) => call.method)).toEqual(["create", "deleteMany"])
    expect(calls[0]?.args.data).toEqual({ token: "t", [PROJECT_FIELD]: PROJECT })
    expect(calls[1]?.args.where).toEqual([projectClause])
  })

  it("fails closed on adapter methods it does not know", () => {
    const { adapter } = build()
    expect(() => adapter.rawQuery).toThrow(/not scoped to a project/)
  })

  it("passes metadata through", () => {
    const { adapter } = build()
    expect((adapter as unknown as { id: string }).id).toBe("fake")
    expect(typeof adapter.createSchema).toBe("function")
  })
})
