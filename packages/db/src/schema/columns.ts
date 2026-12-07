import { newId } from "@ezauth/crypto"
import { text, timestamp, uuid } from "drizzle-orm/pg-core"

/** `timestamptz` read and written as a `Date` (UTC). */
export const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" })

/**
 * Primary key of a table Better Auth writes. Text, because Better Auth sets some IDs itself (single-use
 * records get a deterministic base64url ID); the rest are UUIDv7 strings from `advanced.database.generateId`.
 */
export const authId = () => text("id").primaryKey()

/** Primary key of a table only EZ Auth writes: a UUIDv7 made in the app. */
export const ownId = () =>
  uuid("id")
    .primaryKey()
    .$defaultFn(() => newId())

/** `created_at` / `updated_at` with a database default; Better Auth also writes them itself. */
export const createdAt = () => ts("created_at").notNull().defaultNow()
export const updatedAt = () => ts("updated_at").notNull().defaultNow()
