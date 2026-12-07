/**
 * Per-project rate limiting for Better Auth (ADR 012).
 *
 * Better Auth plugins cannot add `projectId` to Better Auth's own rate-limit model, so each project
 * instance gets this `rateLimit.customStorage`. It counts in `identity.rate_limit` with one atomic
 * `INSERT … ON CONFLICT DO UPDATE` per request, following Better Auth's own rules (`decideConsume` in
 * better-auth/dist/api/rate-limiter):
 * - no row, or the window since the last allowed request has passed: count = 1, allowed;
 * - count below `max`: count + 1, allowed;
 * - otherwise: refused, `retryAfter` seconds until the window frees up.
 * While refused, the count is capped at `max + 1` and the last request time is kept.
 */
import type { IdentityDatabase } from "@ezauth/db"
import type { BetterAuthOptions } from "better-auth"
import { sql } from "drizzle-orm"

export type RateLimitStorage = NonNullable<NonNullable<BetterAuthOptions["rateLimit"]>["customStorage"]>

export function projectRateLimitStorage(db: IdentityDatabase, projectId: string): RateLimitStorage {
  return {
    async consume(key, rule) {
      const now = Date.now()
      const windowMs = rule.window * 1000
      const result = await db.execute<{ count: number; last_request: string | number }>(sql`
        insert into identity.rate_limit as r (project_id, key, count, last_request)
        values (${projectId}, ${key}, 1, ${now}::bigint)
        on conflict (project_id, key) do update set
          count = case
            when ${now}::bigint - r.last_request >= ${windowMs}::bigint then 1
            else least(r.count + 1, ${rule.max + 1}::int)
          end,
          last_request = case
            when ${now}::bigint - r.last_request >= ${windowMs}::bigint then ${now}::bigint
            when r.count >= ${rule.max}::int then r.last_request
            else ${now}::bigint
          end
        returning count, last_request`)
      const row = result.rows[0]
      if (!row) throw new Error("rate limit upsert returned no row")
      if (Number(row.count) <= rule.max) return { allowed: true, retryAfter: null }
      const retryAfter = Math.ceil((Number(row.last_request) + windowMs - now) / 1000)
      return { allowed: false, retryAfter: Math.max(1, retryAfter) }
    },
  }
}
