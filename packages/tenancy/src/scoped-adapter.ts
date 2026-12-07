/**
 * Scopes a Better Auth database adapter to one project (docs/ARCHITECTURE.md §4.3).
 *
 * - `create` always writes `projectId`; a caller cannot choose another one.
 * - Every read, update, delete, count and atomic operation gets `projectId = <project>` added to its
 *   `where` (the Drizzle adapter ANDs it with any OR group, so it applies to the whole query).
 * - `update` data cannot change `projectId`.
 * - Transactions hand out a scoped transaction adapter.
 * - Fail closed: a method this wrapper does not know (a future Better Auth addition) throws instead of
 *   running unscoped.
 *
 * PostgreSQL enforces the same isolation independently (composite foreign keys, per-project unique keys).
 */
import type { DBAdapter, DBTransactionAdapter, Where } from "@better-auth/core/db/adapter"
import type { BetterAuthOptions } from "better-auth"

export type AdapterFactory = (options: BetterAuthOptions) => DBAdapter

export const PROJECT_FIELD = "projectId"

/** Methods whose `where` gets the project condition. */
const WHERE_METHODS = new Set([
  "findOne",
  "findMany",
  "count",
  "update",
  "updateMany",
  "delete",
  "deleteMany",
  "consumeOne",
  "incrementOne",
])

/** Properties passed through untouched: metadata, not data access. */
const PASS_THROUGH = new Set(["id", "options", "createSchema"])

export class TenancyError extends Error {
  override name = "TenancyError"
}

function withoutProjectField(data: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!data) return {}
  if (PROJECT_FIELD in data)
    throw new TenancyError(`"${PROJECT_FIELD}" is set by the tenant runtime, not by callers`)
  return data
}

function scopeWhere(where: Where[] | undefined, projectId: string): Where[] {
  for (const clause of where ?? []) {
    if (clause.field === PROJECT_FIELD)
      throw new TenancyError(`"${PROJECT_FIELD}" conditions are added by the tenant runtime`)
  }
  return [...(where ?? []), { field: PROJECT_FIELD, operator: "eq", value: projectId, connector: "AND" }]
}

function scope<A extends DBAdapter | DBTransactionAdapter>(adapter: A, projectId: string): A {
  return new Proxy(adapter, {
    get(target, property, receiver) {
      if (typeof property === "symbol" || PASS_THROUGH.has(property))
        return Reflect.get(target, property, receiver)

      if (property === "create") {
        return (args: { model: string; data: Record<string, unknown> } & Record<string, unknown>) =>
          target.create({
            ...args,
            data: { ...withoutProjectField(args.data), [PROJECT_FIELD]: projectId },
          } as never)
      }

      if (WHERE_METHODS.has(property)) {
        const method = Reflect.get(target, property, receiver) as (args: unknown) => unknown
        return (args: { where?: Where[]; update?: Record<string, unknown> } & Record<string, unknown>) => {
          const scoped: Record<string, unknown> = { ...args, where: scopeWhere(args.where, projectId) }
          if ("update" in args) scoped.update = withoutProjectField(args.update)
          return method.call(target, scoped)
        }
      }

      if (property === "transaction" && "transaction" in target) {
        return <R>(callback: (trx: DBTransactionAdapter) => Promise<R>) =>
          (target as DBAdapter).transaction((trx) => callback(scope(trx, projectId)))
      }

      const value = Reflect.get(target, property, receiver)
      if (typeof value === "function") {
        throw new TenancyError(`Adapter method "${property}" is not scoped to a project and was refused`)
      }
      return value
    },
  })
}

/** Wraps an adapter factory (such as `drizzleAdapter(db, …)`) so every call is limited to `projectId`. */
export function scopedAdapter(factory: AdapterFactory, projectId: string): AdapterFactory {
  if (!projectId) throw new TenancyError("projectId is required")
  return (options) => scope(factory(options), projectId)
}
