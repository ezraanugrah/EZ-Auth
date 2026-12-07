/**
 * Drizzle relations for the joins Better Auth requests on project tables (a session with its user, a user
 * with their accounts). With `advanced.database.joins` on, the drizzle adapter runs each join as one
 * statement through these relations instead of a second lookup keyed by the foreign key alone.
 *
 * Every relation joins on `(project_id, …)`, matching the composite foreign keys, so the joined rows are
 * filtered by project in SQL too. The tenant suite in packages/tenancy fails if Better Auth ever requests a
 * join that has no relation here (the adapter would fall back to an unscoped lookup).
 */
import { relations } from "drizzle-orm"
import { account, session, user } from "./identity.ts"

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
}))

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, { fields: [session.projectId, session.userId], references: [user.projectId, user.id] }),
}))

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, { fields: [account.projectId, account.userId], references: [user.projectId, user.id] }),
}))
