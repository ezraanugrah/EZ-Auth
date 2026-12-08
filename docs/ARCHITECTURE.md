# EZ Auth — Architecture

**Status:** approved by the owner on 2026-12-07. Versions were checked on the npm registry on 2026-12-07 and are checked again when Phase 1 pins them.

Related: [PRD](PRD.md) · [Security](SECURITY.md) · [Database](DATABASE.md) · [Roadmap](ROADMAP.md) · [Design System](DESIGN_SYSTEM.md)

## 1. Summary

EZ Auth is a hosted identity provider for developers' apps.

- **Developers** sign in to the **console** and create **projects**. A project is one product with its own end users, settings, signing keys and credentials.
- **End users** of a project sign up and sign in on EZ Auth's **hosted pages**.
- The developer's app receives them through **standard OAuth 2.1 / OpenID Connect**. Any OIDC client works: our Next.js SDK, Auth.js, Better Auth's generic OAuth plugin, `openid-client`, or another language.

Built from maintained libraries, never from scratch:

| Concern | Library | Why |
|---|---|---|
| End-user and developer authentication (passwords, email verification, social login, sessions, MFA later) | **Better Auth** 1.7 (MIT) | The most active TypeScript auth framework; first-class Next.js support; plugins for everything below |
| OAuth 2.1 / OIDC provider (authorize, token, userinfo, discovery, JWKS, consent, logout) | **`@better-auth/oauth-provider`** 1.7 with Better Auth's JWT plugin | Implements OAuth 2.1, OIDC Core and RFC 8414; PKCE (S256) required by default; hashed client secrets |
| Password hashing | **`@node-rs/argon2`** (Argon2id) | OWASP's first choice; prebuilt binaries for Vercel's Linux |
| JWT/JWE in our own code (stored-secret encryption, SDK) | **`jose`** | Standard formats, maintained by the author of the certified `oidc-provider` |
| OIDC client in the SDK and tests | **`openid-client`** 6 | Certified relying-party library from the same author |
| Database | **PostgreSQL** (Neon in the cloud, Postgres.app locally) with **Drizzle ORM** | Plain Postgres, no lock-in; Drizzle is light on serverless and supported by Better Auth |

The hard part is **isolating every project's users**, so the same email can exist in two projects as two different people. Better Auth assumes one user pool per app. EZ Auth adds a **tenant runtime** around it (§4): one Better Auth instance per project, built from that project's settings, whose database access is forced into the project's rows. Phase 1 starts with a spike that proves this or switches to the fallback (§4.6).

## 2. Context

```mermaid
flowchart LR
  dev[Developer] -->|manages projects| console[EZ Auth Console<br/>apps/console]
  user[End user] -->|signs in| hosted[EZ Auth hosted pages + OIDC<br/>apps/auth]
  app[Developer's Next.js app] -->|OIDC: authorize, token, JWKS| hosted
  app -->|Management API, secret key| console
  console --> db[(PostgreSQL<br/>Neon)]
  hosted --> db
  hosted -->|social login| idp[GitHub · Google]
  hosted -->|verification and reset emails| mail[SMTP<br/>Gmail now, Resend later]
  console -->|developer verification and reset emails| mail
  console -->|developer sign-in| gh[GitHub OAuth]
```

## 3. Components

The repository is an **npm workspaces monorepo** (npm 11 ships with Node; pnpm or Turborepo would be an extra install).

```
apps/
  console/        Next.js app: landing page, developer console, Management API (/api/v1)
  auth/           Next.js app: hosted sign-in pages and each project's OIDC endpoints
packages/
  db/             Drizzle schema, migrations, connection helper
  tenancy/        Tenant runtime: project config → Better Auth instance, scoped adapter
  crypto/         Thin wrappers over jose and node:crypto (stored-secret encryption, key derivation, token hashing)
  email/          SMTP mailer (nodemailer) and the sign-in email templates (ADR 014)
  ui/             Design-system components (shadcn/ui on Radix, Tailwind 4)
  config/         Shared TypeScript, Biome and Vitest config; env validation with zod
  nextjs/         @ezauth/nextjs — SDK for developers' Next.js apps (Phase 5)
examples/
  nextjs-app/     A Next.js app that signs in through EZ Auth; used by the end-to-end tests
```

### 3.1 Two apps on two origins

The console and the hosted pages are separate Next.js apps, deployed as two Vercel projects, on two origins (`ez-auth-console.vercel.app` and `ez-auth-id.vercel.app` until the owner buys a domain).

- An XSS bug on a hosted sign-in page must not be able to act with a developer's console session. Separate origins keep the cookies and same-origin requests apart.
- Each app gets its own strict Content Security Policy. Hosted pages load no third-party scripts; the one planned exception is Cloudflare Turnstile (Phase 7), loaded only when a CAPTCHA is needed.
- Both apps share packages and one database. Separate database roles per app come in the hardening phase (Roadmap Phase 7).

### 3.2 Console (`apps/console`)

- Developer sign-in with a regular **Better Auth** instance: GitHub (the target audience) and email + password. Implemented in Phase 2.1 (`apps/console/lib/auth.ts`, [ADR 013](adr/013-console-sign-in.md)).
- Better Auth's **organization** plugin for teams (owner, admin, member) and invitations.
- Projects, applications (OAuth clients), social connections, API keys, end-user management, audit log. Projects and applications started in Phase 3 ([ADR 015](adr/015-projects-and-applications.md)): each developer has a personal team until task 2.2, and applications are registered through the tenant runtime's `createOAuthClient`, so the console has no second registration path. Sign-in methods, social credentials (encrypted, ADR 009) and branding followed in task 3.2 ([ADR 016](adr/016-sign-in-methods-and-branding.md)).
- **Management API** at `/api/v1`, authenticated with a project's secret API key, for developers' backends (list and manage users). Described by an OpenAPI file generated from zod schemas.

### 3.3 Hosted auth (`apps/auth`)

Everything is under the project's path until custom domains exist (§6.3):

| Path (provisional, fixed in the spike) | What |
|---|---|
| `/p/<projectRef>/sign-in`, `/sign-up`, `/forgot-password`, `/new-password`, `/email-verified`, `/consent`, `/signed-in`, `/confirm-sign-out`, `/signed-out` | Hosted pages (Next.js pages), themed with the project's logo, color and theme ([ADR 017](adr/017-hosted-pages.md)). The provider's own logout pages are sent on to `confirm-sign-out` and `signed-out` ([ADR 019](adr/019-oidc-endpoints-and-logout.md)) |
| `/p/<projectRef>/*` (every other path) | That project's Better Auth API: email/password (`/sign-in/email`, `/reset-password`, `/verify-email`, ...), social sign-in and its callbacks (`/sign-in/social`, `/callback/github`, `/callback/google`), magic links (`/sign-in/magic-link`, `/magic-link/verify`, only when the project turns them on), sessions ([ADR 018](adr/018-social-sign-in-and-magic-links.md)) |
| `/p/<projectRef>/oauth2/*` | OAuth 2.1 / OIDC: authorize, token, userinfo, revoke, introspect, end session |
| `<issuer>/.well-known/openid-configuration`, JWKS | Discovery and the project's public signing keys |

`projectRef` is an immutable public ID (for example `p_8f3kq2m7x9`), never the renameable slug, because the issuer URL must never change.

## 4. Tenant runtime (per-project isolation)

### 4.1 Model

| Decision | Choice |
|---|---|
| Isolation unit | The **project**. Development and production are two projects in the MVP (an `environment` label marks which), like Clerk's two instances |
| User pool | Per project. Same email in two projects = two users, two passwords, two sessions. Deleting one leaves the other |
| Issuer and keys | Per project: own issuer URL, own RS256 signing keys and JWKS |
| Social login | Per project, with the developer's own GitHub/Google OAuth app credentials (stored encrypted) |
| Storage | Shared tables with a `project_id` column on every row (§4.3) |

### 4.2 Building a project's auth instance

Implemented in `packages/tenancy/src/project-auth.ts` (Phase 1.4, [ADR 002](adr/002-auth-engine-and-tenant-runtime.md)). Shortened:

```ts
betterAuth({
  baseURL: authUrl, basePath: `/p/${project.ref}`,                // issuer <AUTH_URL>/p/<ref>
  secret: deriveSecret(masterSecret, project.id, "better-auth-secret:v1"), // HKDF (node:crypto)
  database: scopedAdapter(drizzleAdapter(db, { provider: "pg", schema: identityAuthSchema }), project.id),
  emailAndPassword: { enabled: project.passwordEnabled, requireEmailVerification: true,
                      password: { hash: hashPassword, verify: … } },        // Argon2id
  plugins: [tenancyPlugin(), jwt({ jwks: { keyPairConfig: { alg: "RS256" } } }), oauthProvider({ /* §5 */ })],
  rateLimit: { enabled: true, customStorage: projectRateLimitStorage(db, project.id) }, // ADR 012
  advanced: { cookiePrefix: `ez_${project.ref}`, defaultCookieAttributes: { path: `/p/${project.ref}` },
              database: { generateId: () => newId(), joins: true } },   // UUIDv7 (ADR 011); scoped joins
  telemetry: { enabled: false },
})
```

`createTenantRuntime` resolves a ref to its instance; `db` comes from `identityDatabase(pool)` so that Better Auth's joins run through the composite relations (§4.3). The console saves each project's methods, social credentials and branding since task 3.2 (ADR 016); the instance reads the password switch today and adds the social providers in Phase 4 (task 4.4).

- **Cache:** an LRU of built instances per warm function (50 per process; Vercel's Fluid compute reuses instances). Editing a project's settings bumps `configVersion`, so the next request builds a fresh instance. Nothing depends on the cache for correctness.
- **Secrets:** each project's Better Auth secret is derived with HKDF from one master secret. Cookies and encrypted keys of one project mean nothing to another.

### 4.3 Scoped database access

Isolation is enforced twice:

1. **In the adapter.** `scopedAdapter` wraps Better Auth's Drizzle adapter. Every `create` gets `projectId`; every `findOne`, `findMany`, `count`, `update`, `delete` and atomic operation gets `projectId = <project>` added to its `where`. Callers cannot set or filter on `projectId` themselves, and an adapter method the wrapper does not know is refused. A small `tenancyPlugin` declares `projectId` on every Better Auth model (`required: false` for Better Auth's input parser; the database requires it).
   Joins (a session with its user, a user with their accounts) run natively, through Drizzle relations on `(project_id, …)`. Without that, Better Auth fetches joined rows with a second lookup that bypasses the wrapper.
   Better Auth's rate limiter is the one exception: plugins cannot add fields to its `rateLimit` model. Each project instance gets a `rateLimit.customStorage` instead, which counts in `identity.rate_limit` keyed by `(project_id, key)` with one atomic upsert (ADR 012).
2. **In PostgreSQL.** Every identity table has `project_id NOT NULL`. Uniqueness is per project (`UNIQUE (project_id, email)`), and child rows point at parents with **composite foreign keys** (`(project_id, user_id) → user(project_id, id)`). A row of project A can never reference a row of project B, even if code were wrong. See [Database §4](DATABASE.md#4-tenant-isolation-in-the-schema).

`packages/tenancy/src/tenant.test.ts` runs the flows for two projects that share an email and asserts that every SQL statement sent to `identity` names the right project. It covers sign-up, verification, sign-in, sessions, deletion, OAuth with `openid-client` and Auth.js, refresh and rate limits. Social sign-in, reset and logout join it in Phase 3.

### 4.4 Why not the alternatives

| Alternative | Why not (now) |
|---|---|
| **One Better Auth instance, one global user pool** | Simplest, but one person = one account across every customer's app. Different products can't keep separate users, settings or social credentials, and deleting a user in one app deletes them everywhere. That is "Sign in with X", not Clerk/Auth0. Kept as owner decision D1 in the [PRD](PRD.md#10-decisions-for-the-owner) |
| **A Postgres schema per project** | Strong isolation, but creating a project runs DDL at runtime (the app needs schema-creation rights), and every migration runs N times. Kept for a later "dedicated database" option for large customers |
| **panva `oidc-provider` alone** | OpenID Certified™ protocol layer, but sign-up, sign-in, reset, email verification, social login, account linking and MFA would all be ours to write. More custom security code is more risk. It is Koa-based and fits Next.js route handlers poorly. It is the fallback's protocol layer (§4.6) |
| **Self-hosted Zitadel, Keycloak, Ory or Logto** | Mature multi-tenant IdPs, but they need an always-on server and container hosting, not free-tier Vercel. A product built on them is mostly configuration of someone else's server |
| **Auth.js (NextAuth)** | A relying-party library, not a provider. Since September 2025 it is maintained by the Better Auth team for security fixes, and new projects are pointed to Better Auth. It stays a supported way for developers to *consume* EZ Auth |

### 4.5 Risks of the chosen approach

| Risk | Mitigation |
|---|---|
| Better Auth is not designed for per-request instances or project-scoped adapters | Phase 1 spike with go/no-go criteria (§4.6); the adapter is Better Auth's public extension point; upgrades re-run the isolation test |
| `@better-auth/oauth-provider` is younger than `oidc-provider` and not OpenID Certified | Run the OpenID Foundation's conformance suite (Basic OP profile) in Phase 7 and fix or report gaps |
| Better Auth was acquired by Vercel (July 2026) | It stays MIT-licensed; a fork is possible; our data model and our customers' integrations (standard OIDC) do not depend on it |
| Instance build cost on cold starts | Measured in the spike: about 3 ms per build, plus 35–68 ms once per project to generate its RSA key (ADR 002); cached afterwards |
| Better Auth 1.8 is in beta with renamed options | Pin 1.7 exactly; upgrade deliberately with the isolation and OIDC test suites |

### 4.6 Phase 1 spike: go/no-go

The spike passes when all of these hold, with evidence:

1. Two projects, one email: separate sign-ups, passwords, sessions and deletion.
2. Every adapter call in every flow carries the right `projectId` (instrumented test), and the database refuses cross-project references.
3. Each project serves its own discovery document and JWKS. `openid-client` and Auth.js both complete authorization code + PKCE against project A. The ID token verifies only with A's keys, and refresh works.
4. A token or session from project A is refused by project B.
5. It runs on a Vercel preview deployment (Node runtime) with Argon2id, with instance build time measured.

**Result (2026-12-07):** all five criteria pass; criterion 5 on the Vercel deployment of task 1.5 (§6.4). Evidence and findings: [ADR 002](adr/002-auth-engine-and-tenant-runtime.md).

**Fallback if it fails:** `oidc-provider` (one Provider per project issuer, created lazily and cached) as the protocol layer. Better Auth, with the same scoped adapter, still handles the hosted sign-in pages and the end-user session that the provider's interactions use. Only the OAuth endpoints change; the database design and the UI stay.

## 5. OAuth 2.1 / OpenID Connect profile

| Item | Choice | Reason |
|---|---|---|
| Grants | `authorization_code` with **PKCE S256 required**, `refresh_token`; `client_credentials` later for machine apps | OAuth 2.1; no implicit grant, no password grant |
| Client types | Confidential web apps (`client_secret_basic` or `client_secret_post`); public SPAs and native apps (PKCE, no secret) | Covers Next.js server apps and SPAs |
| Redirect URIs | Exact string match, registered per application. `http` is allowed only on loopback hosts (`localhost`, `127.0.0.1`, `[::1]`) of development projects: the console checks it, and the tenant runtime sets the plugin's `allowInsecureRedirectUri` to the same rule (ADR 015) | Prevents open redirects and code theft |
| ID token | JWT signed **RS256** (per-project key) | OIDC requires RS256 support for interoperability; ES256/EdDSA can be offered later |
| Access token | JWT for an API audience, else opaque; 15 minutes by default | Resource servers verify JWTs with the JWKS |
| Refresh token | Opaque, rotated on every use, 30 days by default; reuse of an old one revokes the family | Limits stolen-token damage |
| Scopes | `openid`, `profile`, `email`, `offline_access` | Standard claims only in the MVP |
| Subject (`sub`) | Public (the project's user ID); pairwise available later | Developers expect a stable user ID |
| Consent | Skipped for the project's own first-party applications; shown for third-party ones. Every application created in the console is first party: right after registration (which cannot set it) the tenant runtime sets `skip_consent` and `enable_end_session` through the scoped adapter (Roadmap 4.1). `prompt=consent` still shows the consent page. Third-party applications come later | The developer already owns the relationship with its users |
| Logout | RP-initiated logout (`end_session_endpoint`): with an `id_token_hint` for the browser's session the session ends and the browser returns to a registered post-logout redirect URI (set per application in the console) with `state`; without a usable hint the user confirms on the project's `confirm-sign-out` page. The session's access tokens stop working; `offline_access` refresh tokens outlive it (OIDC Back-Channel Logout §2.7), so applications revoke them when they sign the user out ([ADR 019](adr/019-oidc-endpoints-and-logout.md)). Back-channel logout later | Standard for web apps |
| Client registration | Clients are created in the console only. Technically they go through RFC 7591 *protected* registration: the runtime holds a random initial access token per instance and never sends it out. Open and session-backed registration are refused, and end users cannot manage clients (`clientPrivileges` refuses all). Discovery lists `registration_endpoint`, but the hosted app refuses `/oauth2/register` over HTTP with 404 | The plugin's admin API needs an end-user session, which console developers do not have (ADR 002) |
| ID token claims | `sub`, `iss`, `aud`, `nonce`, `at_hash`, `auth_time`, `sid` (the hosted session, for the logout hint), plus `email`, `email_verified`, `name` and `picture` for the granted scopes | Auth.js and other clients read the profile from the ID token |

Developers integrate with any OIDC client. The [Roadmap](ROADMAP.md) (Phase 5) adds `@ezauth/nextjs`, a thin SDK on `openid-client` with an encrypted session cookie (jose), route handlers and a `proxy.ts` helper for Next.js 16.

## 6. Deployment on Vercel

### 6.1 Environments

| Environment | Console and hosted auth | Database | Email |
|---|---|---|---|
| Local | `next dev` on the Mac (ports 3000 and 3001) | Postgres.app 18 (`ezauth_dev`, `ezauth_test`) | Printed to the terminal; the console also writes them to `.ezauth-dev/mail.jsonl`. Never sent |
| Preview (every pull request) | Vercel preview deployments | Planned: a Neon branch per preview (free plan: 10 branches per project). For now, the production database (§6.4) | None: the `SMTP_*` variables are set for Production only |
| Production | Since 2026-12-07, a development deployment on `*.vercel.app` (§6.4). Launch, with the owner's domain, needs the owner | Neon `ezauth-db` main branch, Singapore | Console and hosted auth: Gmail over SMTP once the owner sets `SMTP_*` on each app ([ADR 014](adr/014-email-over-smtp.md)); links are never logged. Hosted auth emails carry the project's name (task 4.3). Later Resend on the owner's domain, through the same SMTP settings |

### 6.2 Vercel limitations and how the design handles them

| Limitation (checked 2026-12-07 in Vercel's docs) | Effect on EZ Auth | Design response |
|---|---|---|
| **Hobby plan is for non-commercial, personal use only** | Fine for development; a public product with customers needs **Pro** (paid) | Develop on Hobby; the move to Pro is an owner decision before launch (PRD D4) |
| Functions are stateless and scale out; instances are reused but not guaranteed | No in-memory sessions, keys or rate-limit counters | All state in Postgres; instance cache is an optimization only |
| Max function duration 300 s (Hobby) | No long-running work | Auth requests are short. Emails go out after the answer through Better Auth's `backgroundTasks` and `waitUntil` (ADR 014); audit writes will use Next.js `after()` |
| **Cron jobs run at most once a day on Hobby**, with loose timing | Cleanup can't be minutely | Expiry is always checked when a token or session is read; a daily job only deletes old rows |
| Database connections from many short-lived functions | Postgres connection exhaustion | Neon's pooled endpoint (PgBouncer) with a small `pg` pool; `attachDatabasePool` on Vercel |
| `*.vercel.app` cannot have wildcard subdomains; wildcards need the domain on Vercel's nameservers | No `<project>.ez-auth.vercel.app` | Path-based project URLs (`/p/<projectRef>`) until the owner buys a domain |
| Preview deployments get new URLs; a GitHub OAuth app accepts one callback URL; Deployment Protection blocks outside callers | Social login and OIDC callbacks break on previews | Better Auth's `oAuthProxy` plugin through a stable URL; protection bypass only for auth routes on previews |
| Runtime logs are kept only briefly on Hobby | Logs can't be the audit trail | Security and audit events are stored in Postgres |
| Native modules work only in the Node.js runtime, not Edge | Argon2id needs Node | All auth routes and `proxy.ts` run on Node.js (the default in Next.js 16) |
| Function region defaults to Washington, D.C. (`iad1`) | Latency to a Singapore database | Set the function region to `sin1`, next to Neon's Singapore region |
| Environment variables are per environment, up to 64 KB in total | Secrets must not leak into the browser or previews | Sensitive env vars, separate values for Preview and Production, never `NEXT_PUBLIC_` for secrets |

### 6.3 Domains (later, needs the owner)

- **Own domain** (for example `ezauth.dev`, about USD 10–20 a year): console at `console.<domain>`, hosted auth at `<projectRef>.auth.<domain>` with a wildcard on Vercel DNS, email from `mail.<domain>`.
- **Custom domains per project** (`auth.customer.com`, CNAME to EZ Auth) through Vercel's Domains API. The number of domains per Vercel project depends on the plan; this is checked before that phase.

### 6.4 Current setup

Set up on 2026-12-07 at the owner's request, with the owner's Vercel account:

| Item | Setting |
|---|---|
| Vercel projects | Team `anugrahniezra`. `ezauth-console` (root `apps/console`) at https://ezauth-console.vercel.app and `ezauth-auth` (root `apps/auth`) at https://ezauth-auth.vercel.app. Both are on Hobby with Node 26.x and the Next.js preset |
| Deployments | Both projects are connected to the GitHub repository. Every push to `main` deploys both apps to production, so `main` must always build. Other branches get preview deployments |
| Build | `vercel.json` in each app sets `regions: ["sin1"]` and `installCommand: "cd ../.. && npm ci --include=dev"`. The install runs from the workspace root's lockfile and keeps the dev dependencies that `next build` needs, such as TypeScript; the default install left them out |
| Database | Neon Free `ezauth-db` (Singapore, PostgreSQL 18), added through Vercel's Neon integration. The apps read only `DATABASE_URL`, the pooled endpoint. The integration also adds `DATABASE_URL_UNPOOLED` and many `PG*`, `POSTGRES_*`, `NEON_*` and `AWS_*` variables that EZ Auth does not use. Migrations run from a developer machine against `DATABASE_URL_UNPOOLED` (`npm run db:migrate`), never during a build |
| Environment of `ezauth-auth` | `EZAUTH_SECRET`: a sensitive variable, with different values for Production and Preview. The Production value is shared with `ez-auth` and `ezauth-console` (rotated on 2026-12-07 with the owner's approval; a copy is in the owner's macOS Keychain as "EZ Auth production EZAUTH_SECRET", for smoke tests). `AUTH_URL`: `https://ezauth-auth.vercel.app` in Production; a preview falls back to its own URL. `DATABASE_URL`: from the integration. Needed for project emails since task 4.3, set by the owner: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` (sensitive) and `EMAIL_FROM`, Production only, as on the console (also on `ez-auth`). Needed for GitHub and Google sign-in since task 4.4: `EZAUTH_ENCRYPTION_KEYS` (sensitive) with the **same value as the console** ([ADR 009](adr/009-stored-secret-encryption.md), [ADR 018](adr/018-social-sign-in-and-magic-links.md)); until it is set the hosted pages offer no provider buttons (also on `ez-auth`) |
| Environment of `ezauth-console` (needed since Phase 2.1) | `DATABASE_URL`, and `EZAUTH_SECRET` with the **same value as the hosted auth app** (ADR 013). Needed for projects (Phase 3): `AUTH_URL`, the hosted auth app's URL (`https://ezauth-auth.vercel.app`), not a secret; until it is set the Projects pages say projects are not set up. Needed for projects' social credentials (task 3.2): `EZAUTH_ENCRYPTION_KEYS` (sensitive, [ADR 009](adr/009-stored-secret-encryption.md)); until it is set the Sign-in methods page says social connections are not set up. The hosted auth apps need the same value for social sign-in (task 4.4). Optional: `CONSOLE_URL` (defaults to the production URL); `GITHUB_CLIENT_ID` plus `GITHUB_CLIENT_SECRET` (sensitive) for GitHub sign-in; `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` (sensitive) and `EMAIL_FROM` for email ([ADR 014](adr/014-email-over-smtp.md)), Production only. Until the first two are set, the console's auth pages say "Sign-in is not set up yet". Set on 2026-12-07: Production `EZAUTH_SECRET` (shared) and `DATABASE_URL` (the Neon integration, Production only) |
| `ez-auth` | A second project for `apps/auth`, created by the owner on 2026-12-07 (https://ez-auth.vercel.app). It first had no environment variables, so its project routes answered 500 (`Invalid environment: DATABASE_URL, EZAUTH_SECRET`). Since 2026-12-07 it has the shared Production `EZAUTH_SECRET` and the Neon `DATABASE_URL` (Production only). Every app on the shared database needs the same `EZAUTH_SECRET`, because the projects' signing keys are encrypted with secrets derived from it |
| Demo project | `p_ab1672c5d9c3147c` ("EZ Auth Demo"), which `packages/tenancy/scripts/smoke.ts` uses to check the deployment end to end. `npm run test:interop` (Roadmap 4.6) does not use it: it creates two temporary projects and deletes them |

Known gaps, which need the owner in the Vercel and Neon dashboards:
- **Previews share the production database.** The integration gives Production, Preview and Development the same `DATABASE_URL`. Previews use a different `EZAUTH_SECRET`, so they cannot decrypt the projects' signing keys stored there. The fix is the integration's preview branching, which gives each preview its own Neon branch.
- **`DATABASE_URL` is a plain variable, not a sensitive one,** because the integration manages it (§6.2 and Security §3.4 expect sensitive variables).
- **Email.** The console sends over Gmail SMTP once the owner sets the `SMTP_*` variables on `ezauth-console` ([ADR 014](adr/014-email-over-smtp.md)). Until then, developers cannot verify their email on the live site. Since task 4.3 the hosted auth apps send project emails the same way, once the owner sets the same `SMTP_*` variables on `ezauth-auth` and `ez-auth`; until then end users cannot finish signing up on the live site. Resend needs the owner's domain ([PRD D5](PRD.md#10-decisions-for-the-owner)).

## 7. Technology and versions

Latest on npm on 2026-12-07; Phase 1 pins exact versions in `package-lock.json`.

| Area | Choice | Version | Compatibility notes |
|---|---|---|---|
| Runtime | Node.js LTS | 26.x (Mac: 26.14.0) | Vercel's default runtime is 26.x; Next.js 16 needs ≥ 20.9 |
| Package manager | npm workspaces | 11.21 | Already installed; no corepack (removed from Node 25+) |
| Framework | Next.js (App Router) + React | 16.5.0 + 19.3.1 | Better Auth peer range `next ^14 \|\| ^15 \|\| ^16`, `react ^18 \|\| ^19` |
| Language | TypeScript | 7.0.2 | Checked in Phase 1.1: `tsc` and `next build` both type-check with it and fail on type errors |
| Auth framework | `better-auth` | 1.7.29 (1.8 in beta) | Includes Kysely and Drizzle adapters; telemetry turned off explicitly |
| OIDC provider | `@better-auth/oauth-provider` | 1.7.29 | Same release train as `better-auth` |
| Passkeys (Phase 7) | `@better-auth/passkey` | 1.7.29 | Uses SimpleWebAuthn |
| Password hashing | `@node-rs/argon2` | 2.2.2 | Prebuilt for `linux-x64-gnu` and `linux-arm64-gnu` (Vercel) and macOS x64 (the Mac) |
| JOSE | `jose` | 6.3.0 | |
| OIDC client (SDK, tests) | `openid-client` | 6.9.1 | |
| Relying-party check (tests only) | `@auth/core` (Auth.js) | 0.41.3 | Used in the tenancy suite to prove an Auth.js app can sign in through a project |
| ORM and migrations | `drizzle-orm` + `drizzle-kit` | 0.45.4 + 0.31.11 | Better Auth's Drizzle adapter accepts `^0.45.2` and 1.0 RCs. Drizzle 1.0 is at RC 6: Phase 1 decides whether to start on 1.0 |
| Postgres driver | `pg` | 8.23.1 | Works with Neon's pooled endpoint and local Postgres |
| Database | PostgreSQL | 18 locally; 17 or 18 on Neon | UUIDv7 generated in the app, so either version works |
| Validation | `zod` | 4.6.7 | Same major as Better Auth's own dependency |
| Email | `nodemailer` | 10.6.4 | SMTP with TLS, in `packages/email` (ADR 014). Gmail now; Resend and most providers accept SMTP, so switching changes only environment variables |
| UI | Tailwind CSS + shadcn/ui (Radix) + Lucide | 4.3.5 + CLI 4.24.1 + `radix-ui` 1.8.3 + 1.88.0 | shadcn copies components into `packages/ui`; nothing to lock in |
| Tests | Vitest + Playwright | 5.1.2 + 1.65.2 | Playwright uses the Mac's installed Chrome locally (no browser download) |
| Lint and format | Biome | 2.6.10 | |
| Optional | `@upstash/ratelimit` + `@upstash/redis` | 2.2.4 + 1.41.1 | Only if Postgres-backed rate limiting proves too slow |

## 8. Free-tier fit (development)

| Service | Free plan (checked 2026-12-07) | EZ Auth's use |
|---|---|---|
| Vercel Hobby | Non-commercial only; functions up to 300 s; cron once a day | Two projects (console, auth) with preview deployments |
| Neon Free | 100 projects; 100 CU-hours of compute per project per month; 1 GB storage per project; 10 branches; scales to zero after 5 minutes idle | One Neon project in Singapore; a branch per preview |
| Gmail SMTP | About 500 recipients a day for a personal account (2,000 with Google Workspace); needs 2-Step Verification and an app password | The console's verification and reset emails until a domain exists (ADR 014) |
| Resend Free | 3,000 emails a month, 100 a day; needs a verified domain to email anyone but yourself | Verification and reset emails once a domain exists |
| GitHub | Public repository: Actions minutes, secret scanning and Dependabot are free | CI, dependency updates, secret scanning with push protection |
| Upstash Redis (optional) | Free tier with a monthly command limit (check their pricing page) | Not used unless needed |

Nothing in the design requires a paid service until launch. Paid steps, each needing the owner's approval: a domain, Vercel Pro for commercial use, a paid Neon plan for longer backups.

## 9. Avoiding lock-in

- **Customers:** they integrate through standard OIDC, so they can leave EZ Auth or use any client library.
- **Vercel:** both apps are plain Next.js and run with `next start` on any Node host. We avoid Vercel-only storage (KV, Edge Config, Blob). `@vercel/functions` is used only behind a small wrapper.
- **Neon:** we use a standard Postgres connection string; Supabase, RDS or a local server work the same.
- **Resend:** behind `EmailSender`; SMTP or another provider is one class.
- **Better Auth:** MIT-licensed; our schema and tenancy layer are ours.

## 10. Architecture decisions

Each accepted decision gets a file in `docs/adr/` when it is implemented.

| # | Decision | Status |
|---|---|---|
| 001 | Per-project user pools; the project is the isolation unit | Proposed (owner decision D1) |
| 002 | Better Auth + `@better-auth/oauth-provider` as the auth engine, behind a tenant runtime; `oidc-provider` as the fallback | Accepted 2026-12-07; all five spike criteria pass ([ADR](adr/002-auth-engine-and-tenant-runtime.md)) |
| 003 | Shared tables with `project_id`, composite keys and a scoped adapter | Proposed |
| 004 | Two Next.js apps (console, hosted auth) on separate origins, one npm-workspaces monorepo | Proposed |
| 005 | PostgreSQL with Drizzle; Neon for cloud environments; no vendor-specific database features | Accepted, implemented in Phase 1.3 ([ADR](adr/005-postgresql-with-drizzle.md)) |
| 006 | Argon2id for passwords; RS256 per-project signing keys; refresh token rotation | Proposed |
| 007 | Path-based project URLs until a domain exists; subdomains and custom domains later | Proposed |
| 008 | Vercel Hobby for development only; Pro decided before launch | Proposed (owner decision D4) |
| 009 | Stored secrets (social credentials) encrypted as JWE with a versioned key from the environment | Accepted, implemented in Phase 3.2 ([ADR](adr/009-stored-secret-encryption.md)) |
| 010 | No custom cryptography or protocol code; only maintained libraries | Owner's rule |
| 011 | Text IDs (UUIDv7 strings) in tables Better Auth writes, uuid IDs in EZ Auth's own tables | Accepted, implemented in Phase 1.3 ([ADR](adr/011-database-identifiers.md)) |
| 012 | Project rate limits counted in `identity.rate_limit` through Better Auth's `rateLimit.customStorage`, one atomic upsert per request | Accepted in Phase 1.3 (table); implemented in Phase 1.4 (`packages/tenancy/src/rate-limit.ts`) |
| 013 | Console sign-in: one Better Auth instance, secret derived from `EZAUTH_SECRET`, `__Host-` cookies, GitHub never linked to unverified accounts, `oAuthProxy` deferred | Accepted, implemented in Phase 2.1 ([ADR](adr/013-console-sign-in.md)) |
| 014 | Email over SMTP with `nodemailer` (Gmail with an app password until the owner has a domain), sent in the background with `waitUntil` | Accepted 2026-12-07, implemented for the console ([ADR](adr/014-email-over-smtp.md)) |
| 015 | Projects and applications in the console: personal teams until Teams exist, clients registered through the tenant runtime, secrets shown once, loopback `http` only on development projects | Accepted 2026-12-07, implemented in Phase 3 ([ADR](adr/015-projects-and-applications.md)) |
| 016 | Sign-in methods, social credentials and branding: one locked transaction per save that bumps `config_version`, write-only social secrets, logo URL / color / theme only, button text contrast 4.5:1, inert live preview | Accepted 2026-12-08, implemented in Phase 3.2 ([ADR](adr/016-sign-in-methods-and-branding.md)) |
| 017 | Hosted pages: the provider's signed request on `sign-in` and `consent` (renewed by the page before it runs out, codes stay 60 s), `return_to` limited to the project's authorize endpoint elsewhere and in emails, verification signs in and resumes, console applications first party | Accepted 2026-12-08, implemented in Phase 4.1–4.3 ([ADR](adr/017-hosted-pages.md)) |
| 018 | Social sign-in and magic links: credentials decrypted when the runtime builds a project's instance and kept only there, linking only when both emails are verified, provider tokens encrypted, the provider continues the application's request through GitHub/Google, magic links hashed, single use, 15 minutes | Accepted 2026-12-08, implemented in Phase 4.4 ([ADR](adr/018-social-sign-in-and-magic-links.md)) |
| 019 | OIDC endpoints and logout: the provider's revocation, introspection and end session tested per project; post-logout redirect URIs registered in the console; the provider's logout pages sent on to branded hosted pages with its cookies kept, without changing what it decides; `offline_access` refresh tokens outlive the browser session | Accepted 2026-12-08, implemented in Phase 4.5 ([ADR](adr/019-oidc-endpoints-and-logout.md)) |
