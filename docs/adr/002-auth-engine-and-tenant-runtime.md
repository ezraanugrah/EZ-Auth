# ADR 002 — Auth engine: Better Auth behind a tenant runtime

- **Status:** accepted on the evidence of the Phase 1.4 spike (2026-12-07): all five go/no-go criteria pass, criterion 5 on the Vercel deployment of task 1.5. The fallback (`oidc-provider`) has not been needed.
- **Related:** [Architecture §4](../ARCHITECTURE.md#4-tenant-runtime-per-project-isolation) · [Architecture §5](../ARCHITECTURE.md#5-oauth-21--openid-connect-profile) · [Database §4](../DATABASE.md#4-tenant-isolation-in-the-schema) · ADR 003, 006, 012 · code in `packages/tenancy`

## Context

The plan uses Better Auth 1.7.29 with `@better-auth/oauth-provider` as the auth engine, one instance per project, so that every project has its own users, issuer, keys and cookies. Better Auth is not designed for per-project instances or for an adapter that scopes every call to a project. [Architecture §4.6](../ARCHITECTURE.md#46-phase-1-spike-gono-go) therefore set five go/no-go criteria for a spike, with `oidc-provider` as the fallback.

## Decision

Better Auth stays the engine. `packages/tenancy` is the only place that builds project instances:

- **`buildProjectAuth(options, project)`** builds one instance per project:
  - base path and OIDC issuer `<AUTH_URL>/p/<ref>`;
  - a secret derived with HKDF from `EZAUTH_SECRET` and the project ID;
  - the scoped Drizzle adapter;
  - Argon2id passwords (`@ezauth/crypto/password`), with email verification required;
  - RS256 signing keys from the `jwt` plugin (2048-bit, stored per project);
  - the OAuth/OIDC profile of Architecture §5;
  - per-project rate limits (ADR 012);
  - cookies named `__Secure-ez_<ref>.*` with `Path=/p/<ref>`;
  - UUIDv7 IDs, native joins, and telemetry off.
- **`createTenantRuntime(options)`** resolves a project ref to its instance. It keeps an LRU cache (50 per process) keyed by `<project id>:<config version>`, so a settings change builds a fresh instance.
- **`scopedAdapter(factory, projectId)`** wraps Better Auth's adapter in a Proxy:
  - `create` always writes `projectId`;
  - every `where` gets `projectId = <project>` added;
  - callers can neither set nor filter on `projectId` themselves;
  - transactions get a scoped adapter;
  - any adapter method it does not know (a future Better Auth addition) is refused instead of running unscoped.
- **`tenancyPlugin()`** declares `projectId` on every identity model.
- **`createOAuthClient(metadata)`** is how the console creates a project's OAuth applications (see finding 4).

## Evidence

The suite is `packages/tenancy/src/tenant.test.ts` (17 tests). It uses a real PostgreSQL database, the real runtime and two projects. Next to it, `scoped-adapter.test.ts` has 18 unit tests. Both run in CI against PostgreSQL 18. Every statement Drizzle sends is recorded.

| # | Criterion | Result | Shown by |
|---|---|---|---|
| 1 | Two projects, one email: separate sign-ups, passwords, sessions and deletion | **Pass** | The same email signs up in both projects; each password works only in its own project; both hashes are `$argon2id$v=19$m=19456,t=2,p=1$…`. A verification link from A is refused by B. A's session is refused by B, even under B's cookie name. Deleting B's user through A's instance does nothing; deleting A's user leaves B's |
| 2 | Every adapter call carries the right `projectId`; the database refuses cross-project references | **Pass** | Checked per statement, which is stricter than per adapter call: every SQL statement sent to `identity` in the whole suite names exactly one project and filters on `project_id`, including joins and the rate limiter. PostgreSQL's refusals are in `packages/db/src/migrations.test.ts` |
| 3 | Per-project discovery and JWKS; `openid-client` and Auth.js complete code + PKCE against A; ID token verifies only with A's keys; refresh works | **Pass** | Issuer, endpoints and keys differ per project; no `kid` is shared. `openid-client` 6.9.1: authorization code + PKCE S256 + state + nonce, ID token (RS256, 1 h), UserInfo, refresh rotation, and reuse of an old refresh token revoking the family. Auth.js (`@auth/core` 0.41.3): full sign-in with PKCE, state and nonce, ending in an Auth.js session with the user's email. The ID token fails verification with B's keys or B's issuer |
| 4 | A token or session from A is refused by B | **Pass** | A's access token at B's UserInfo: 401. A's client at B's token and introspection endpoints: `invalid_client`. A's `client_id` at B's authorize endpoint gets no code. A's session cookie at B: no session |
| 5 | Runs on a Vercel preview (Node runtime) with Argon2id; instance build time measured | **Pass** | `packages/tenancy/scripts/smoke.ts` against https://ezauth-auth.vercel.app: Vercel Hobby, Node 26 runtime, functions in `sin1`, Neon Free in Singapore. It ran on a production deployment, the same build a preview runs. The 14 checks run over real HTTP: sign-up with Argon2id, the 403 before verification, email verification, the session cookie, then code + PKCE with `openid-client`, the ID token verified against the deployed JWKS, UserInfo, and refresh rotation with the old token refused. The script deletes what it creates. Timings below come from the `Server-Timing` header |

Local timings on the development Mac (Intel Core i5, Node 26.14.0), three runs:

| Step | Time |
|---|---|
| Argon2id hash (19 MiB, t=2, p=1) | 14–16 ms |
| Building a project instance | 2.8–3.6 ms (target under 50 ms) |
| First request to a fresh instance (discovery) | 2–3 ms |
| First JWKS request (generates and stores the RSA-2048 key pair, once per project) | 35–68 ms |

On Vercel (`sin1`, Neon pooled connection in Singapore, 2026-12-07):

| Step | Time |
|---|---|
| Resolving a project on a fresh function instance: the project query, a new database connection, then the instance build | 27–130 ms |
| Resolving a project from the instance cache | 2.8–24 ms, usually under 4 ms |
| Sign-up (Argon2id hash and the database writes) | 78 ms |
| Sign-in refused until the email is verified (includes the Argon2id check) | 45 ms |
| First JWKS request (key pair generated and stored) | 69 ms |
| Later JWKS requests | 7–14 ms |
| Discovery | 7–20 ms. Better Auth sends `Cache-Control: public, max-age=15`, so Vercel's CDN answers repeats for 15 s (`x-vercel-cache: HIT`) |

## What the spike found, and what changed

1. **Better Auth's input parser demands `required` fields before the adapter runs.** Sign-up failed with "projectId is required". `tenancyPlugin` now declares `projectId` as `required: false`, still with `input: false` and `returned: false`. The database still requires it (`NOT NULL`, composite keys), and the scoped adapter sets it on every write.
2. **Joins bypassed the adapter wrapper.** Better Auth fetches a session's user and a user's accounts with a second lookup on its inner adapter, keyed by the foreign key alone. The composite foreign keys meant no row of another project could ever be returned, but those statements had no `project_id` filter. Native joins are now on (`advanced.database.joins`), with Drizzle relations that join on `(project_id, …)` (`packages/db/src/schema/identity-relations.ts`). Each join is now one statement, filtered by project, and a session lookup costs one round trip instead of two. The runtime's database must come from `identityDatabase(pool)`. If Better Auth ever requests a join without a relation, the statement check fails.
3. **By default, any signed-in end user could create, list, update and delete OAuth clients.** The plugin authorises client management for any session unless `clientPrivileges` is set. Both `clientPrivileges` and `resourcePrivileges` now refuse everything, so end users cannot manage clients or resources.
4. **Creating a client needs an end-user session.** `adminCreateOAuthClient` requires a session from the project's own user pool, and console developers are not in that pool. Clients are therefore created through RFC 7591 *protected* registration:
   - `createOAuthClient` calls the registration endpoint in process, with an initial access token that each instance generates at random and never sends anywhere;
   - the client is owned by the project (`reference_id` = project ID);
   - open and session-backed registration are refused, and a forged token gets 401.
   The cost: discovery lists a `registration_endpoint` that no outside caller can use. The hosted auth app's route handler (`handleProjectRequest` in `packages/tenancy/src/http.ts`) refuses `/oauth2/register` over HTTP with 404, in every spelling of the path. Architecture §5 records this.
5. **ID tokens carried no profile claims.** The plugin puts email and name only in UserInfo, but Auth.js reads the profile from the ID token. `customIdTokenClaims` now adds `email`, `email_verified`, `name` and `picture`, according to the granted scopes.
6. **Registration cannot set `skip_consent`.** Every client currently sees the consent step. How first-party applications skip it is decided in Phase 4 (the consent page or an update path).
7. **Better Auth's runtime schema check cannot see a wrapped adapter.** The check is registered against the adapter object, and the Proxy is a different object. `packages/db/src/schema.test.ts` runs the same check in CI.
8. **The rate limiter needs the client's IP address.** It reads `X-Forwarded-For`, which Vercel sets. On other hosts, the proxy must set it and `advanced.ipAddress` must name the trusted header.

Two things checked that needed no change:
- PKCE is required for every client by default (`requirePKCE ?? true`), S256 is the only method, and registration cannot turn it off.
- Email verification links are JWTs signed with the project's derived secret, so they mean nothing to another project.

## Consequences

- Every Better Auth upgrade re-runs the tenancy suite. A new adapter method is refused until the scoped adapter knows it, and an unscoped statement fails the suite.
- The fallback stays documented in Architecture §4.6 but is not planned.
- Open items:
  - previews use the production database until each preview gets its own Neon branch (task 1.5, Architecture §6.4);
  - consent for first-party applications (Phase 4);
  - the OpenID conformance suite (Phase 7).
