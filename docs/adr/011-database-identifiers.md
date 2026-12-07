# ADR 011 — Database identifiers

- **Status:** accepted; implemented in Phase 1.3 (2026-12-07).
- **Related:** [Database §2](../DATABASE.md#2-database-engine-and-access) · [ADR 005](005-postgresql-with-drizzle.md)

## Context

The plan said "UUIDv7 generated in the app". While building the schema we found two facts in Better Auth 1.7.29:

1. **Better Auth sets some IDs itself.** Single-use records are keyed by an ID derived from the value they guard, so a duplicate insert fails. Examples are verification reservations and `private_key_jwt` assertions. With a custom `generateId` function, that ID is a base64url digest, not a UUID. Inserting it into a `uuid` column would fail.
2. **Better Auth's `generateId: "uuid"` mode lets PostgreSQL make the ID** (`gen_random_uuid()`, a random UUIDv4). That gives up time ordering, and UUIDv7 in the database (`uuidv7()`) exists only on PostgreSQL 18.

## Decision

- **Tables Better Auth writes** (the console's auth tables and every `identity` table except `rate_limit`) have **`text` primary keys**. Better Auth gets `newId` (`crypto.randomUUIDv7()` in `packages/crypto`) as `advanced.database.generateId`, so its ordinary IDs are UUIDv7 strings; its deterministic IDs fit too.
- **Tables only EZ Auth writes** (`project`, `social_connection`, `api_key`, `audit_event`) have **`uuid` primary keys** made by the app with the same `newId`.
- `project_id` is therefore a 16-byte `uuid` on every identity row and at the start of every identity index.

## Consequences

- An invalid ID in a request (for example from a URL) cannot crash a query with a PostgreSQL type error; it simply finds nothing.
- Text IDs take about 37 bytes instead of 16 in Better Auth's tables. At the sizes in [Database §6](../DATABASE.md#6-size-estimate-on-the-free-plan) that is a few hundred bytes per end user.
- UUIDv7 IDs sort by creation time to the millisecond. IDs made in the same millisecond are in random order, so nothing may rely on ID order within a millisecond.
