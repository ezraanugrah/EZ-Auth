# CLAUDE.md — working on EZ Auth

Guidance for Claude Code (and any AI assistant) in this repository. Read this file and [docs/ROADMAP.md](docs/ROADMAP.md) before any task.

## Project in one paragraph

EZ Auth (*Authentication made easy*) is a hosted, multi-project authentication platform for developers on GitHub, Vercel and Next.js, inspired by Clerk, Auth0 and Better Auth.

- **Console:** developers create projects there, each with its own isolated end users, sign-in methods, branding, OAuth applications, API keys and signing keys.
- **Hosted pages and OIDC:** end users sign in on EZ Auth's hosted pages. Apps connect through standard OAuth 2.1 / OpenID Connect.
- **Stack:** an npm-workspaces monorepo with two Next.js 16 apps (`apps/console`, `apps/auth`), Better Auth with `@better-auth/oauth-provider` behind a per-project tenant runtime, PostgreSQL with Drizzle, and Vercel.

## Current state

- **Phase 0 approved on 2026-12-07:** the owner accepted every proposal (decisions D1–D6, D8, D9 in [PRD §10](docs/PRD.md#10-decisions-for-the-owner); D7, the licence, had no proposal and stays open).
- **Phase 1 approved on 2026-12-07.** The task 1.5 preview gaps were deferred.
- **Phase 2:** 2.1 (console sign-in) is live and 2.4 (console shell) is done. The owner deferred 2.2 (Teams) and 2.3 (Account settings) on 2026-12-07.
- **Phase 3 approved and in progress (2026-12-07).** Projects, applications and the setup page work locally ([ADR 015](docs/adr/015-projects-and-applications.md)). The live console also needs `AUTH_URL` on `ezauth-console`, which the owner must approve. The owner's goal: their own app signs its users in through EZ Auth, which also needs the hosted pages of Phase 4.
- **Task 3.2 done on 2026-12-08** (sign-in methods, encrypted social credentials and branding with a live preview: [ADR 016](docs/adr/016-sign-in-methods-and-branding.md), [ADR 009](docs/adr/009-stored-secret-encryption.md)). The owner then deferred the rest of Phase 3 (3.1 rename/delete/restore, 3.3 native apps and secret rotation, 3.4 API keys). Saving social credentials on the live console needs a production `EZAUTH_ENCRYPTION_KEYS` on `ezauth-console`, which the owner must approve.
- **Phase 4 approved and in progress (2026-12-08, "Ya, mulai Phase 4").** 4.1 (runtime reads every setting; console apps are first party), 4.2 (hosted pages) and 4.3 (project emails) are done ([ADR 017](docs/adr/017-hosted-pages.md)), 4.4 (GitHub, Google, magic links: [ADR 018](docs/adr/018-social-sign-in-and-magic-links.md)) on 2026-12-08 ("Ya, lanjut 4.4"), and 4.5 (OIDC endpoints, post-logout redirect URIs, branded logout pages: [ADR 019](docs/adr/019-oidc-endpoints-and-logout.md)) on 2026-12-08 ("kerjakan dan lanjutkan"), and 4.6 (interoperability: `npm run test:interop` passed 5 of 5 against https://ezauth-auth.vercel.app) on 2026-12-08 ("Ya, lanjut 4.6"). **Every Phase 4 task is done; Phase 5 waits for the owner's approval of Phase 4.** `packages/tenancy/src/http.ts` sends the provider's logout HTML pages on to `confirm-sign-out` / `signed-out` by their `data-oidc-logout-*` markers; the tests fail if a provider upgrade changes them. Social credentials are decrypted only in `packages/tenancy/src/social.ts` and stay inside the project's instance, never in `TenantProject`. The hosted auth apps need the console's `EZAUTH_ENCRYPTION_KEYS` for GitHub/Google (owner's decision). Hosted pages live in `apps/auth/app/p/[ref]/(pages)/`; never add a page whose path is a Better Auth endpoint (`/reset-password`, `/verify-email`, ...). `npm run test:e2e` now starts both dev servers. End users can finish signing up on the live site only once the owner sets `SMTP_*` on the hosted auth apps.
- The owner said they will do the Vercel hosting themselves (2026-12-07), and asked Claude to fix errors when they come up. Changing production secrets or env vars still needs the owner's explicit yes.
- **Three Vercel projects deploy from `main`:**
  - `ezauth-console`;
  - `ezauth-auth`;
  - `ez-auth`, a second copy of `apps/auth` created by the owner.

  They share one Production `EZAUTH_SECRET` (the owner's Keychain item "EZ Auth production EZAUTH_SECRET") and the Neon database. Details: [Architecture §6.4](docs/ARCHITECTURE.md#64-current-setup).
- The owner asked to **push every update** ("jangan lupa selalu di push ketika ada update"). Commit and push each finished task; never deploy or change cloud settings without the owner.
- **Hosting (task 1.5) has been live since 2026-12-07,** set up at the owner's request ([Architecture §6.4](docs/ARCHITECTURE.md#64-current-setup)):
  - https://ezauth-console.vercel.app and https://ezauth-auth.vercel.app (Vercel team `anugrahniezra`, functions in `sin1`);
  - Neon `ezauth-db` in Singapore;
  - every push to `main` deploys both apps to production, so run lint, typecheck, tests and build before pushing;
  - schema changes need `npm run db:migrate` against Neon's `DATABASE_URL_UNPOOLED` (ask the owner first).
- The GitHub repository is `ezraanugrah/EZ-Auth` (public), renamed from `EZ-Auth.` on 2026-12-07 (decision D9; GitHub redirects the old URL).

## Rules from the owner (always apply)

1. Security first. Never implement cryptography or OAuth/OIDC protocols yourself; use maintained libraries (Better Auth, `@better-auth/oauth-provider`, `jose`, `openid-client`, `@node-rs/argon2`, `node:crypto`).
2. Never commit secrets. The repository is **public**. Secrets live in `.env` (git-ignored) and Vercel's sensitive environment variables; keep `.env.example` current with placeholders only.
3. Modern, minimalist UI from `packages/ui` ([Design System](docs/DESIGN_SYSTEM.md)); no duplicated components in apps.
4. Modular, maintainable code; free-tier-compatible infrastructure during development; avoid unnecessary vendor lock-in.
5. Work phase by phase. A phase starts only after the owner approves the previous one. Every task has acceptance criteria before work starts.
6. Ask the owner before creating accounts, using paid services, changing cloud or repository settings, publishing packages, or installing software on the Mac.
7. Do not claim something works without testing it. Flows that touch a deployment, a browser or email need evidence.
8. Record important technical decisions as ADRs (table in [Architecture §10](docs/ARCHITECTURE.md#10-architecture-decisions), one file per ADR in `docs/adr/` once implemented).
9. Inspect existing files before overwriting them.

## Definition of done (per task, from Phase 1)

1. Code written.
2. Tests pass locally and in CI.
3. Acceptance criteria checked, with evidence where needed.
4. Roadmap status and related docs updated.
5. Changes reviewed for secrets.
6. Committed with a clear message and pushed to `origin` (github.com/ezraanugrah/EZ-Auth).

## Architecture rules

- **Tenant isolation is the top invariant:**
  - Every `identity.*` row has `project_id`.
  - Never query identity tables without it.
  - Never bypass the scoped adapter in `packages/tenancy`.
  - The database's composite keys must stay.
  - Any change to auth flows re-runs the two-project isolation suite (`packages/tenancy/src/tenant.test.ts`), which fails on any `identity` statement without the right `project_id`.
  - The tenant runtime's database comes from `identityDatabase(pool)`, so Better Auth's joins stay scoped.
- Only `packages/tenancy` builds Better Auth instances for projects. Only `packages/crypto` calls `jose` / `node:crypto` for stored secrets, key derivation and token hashing.
- OAuth profile ([Architecture §5](docs/ARCHITECTURE.md#5-oauth-21--openid-connect-profile)):
  - PKCE S256 is required for every client.
  - Redirect URIs match exactly.
  - No implicit or password grants.
  - ID tokens are RS256 with per-project keys.
  - Refresh tokens rotate with reuse detection.
- Secrets never reach the browser, logs or error messages. Client secrets and API keys are stored hashed and shown once; social credentials are encrypted.
- Auth routes run on the Node.js runtime (Argon2id is native).
- No Vercel-only storage (KV, Edge Config, Blob) and no Neon-only SQL. The apps must run with `next start` on any Node host and any PostgreSQL.
- Better Auth telemetry is turned off explicitly.
- Pin exact dependency versions (`package-lock.json`). Better Auth packages move together on one version.

## Commands

From the repository root (npm workspaces):

| Command | What it does |
|---|---|
| `npm ci` | Install exact versions from `package-lock.json` |
| `npm run dev:console` / `npm run dev:auth` | Console on http://localhost:3000, hosted auth on http://localhost:3001 |
| `npm run lint` / `npm run format` | Biome check / fix (Markdown is excluded: Biome would re-pad every table) |
| `npm run typecheck` | `tsc --noEmit` in every workspace (TypeScript 7) |
| `npm test` | Vitest, all packages (database tests need Postgres.app running) |
| `npm run test:e2e` | Playwright in the installed Chrome; reuses a running console dev server or starts one |
| `npm run test:interop` | `e2e/interop.spec.ts` against a deployment: openid-client and Auth.js through its hosted pages, project B refusing project A. Needs that deployment's `INTEROP_AUTH_URL`, `DATABASE_URL` and `EZAUTH_SECRET`; creates two temporary projects and deletes them. Running it against production needs the owner's yes |
| `npm run build` | `next build` of both apps |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` (from `.env`) |
| `npm run db:generate` | Turn a schema change in `packages/db/src/schema/` into a new SQL migration (review and commit it) |
| `npm run db:create-project -- "<name>" [team-slug]` | Create a project (and its team, if new) in `DATABASE_URL`; prints the project ref |
| `node apps/console/scripts/smoke.ts` | The same check for a running console (developer sign-up, verification, session, sign-out, reset). Needs `CONSOLE_URL`, `DATABASE_URL` and `EZAUTH_SECRET` of that deployment |
| `node packages/tenancy/scripts/smoke.ts` | End-to-end check of a running auth app over HTTP. Needs that deployment's `AUTH_URL`, `PROJECT_REF`, `DATABASE_URL` and `EZAUTH_SECRET` in the environment; deletes what it creates |

Add dependencies with exact versions (`.npmrc` has `save-exact=true`): `npm install <pkg>@<version> -w <workspace>`.

Local emails (console verification and reset links) are printed by the dev server and appended to `.ezauth-dev/mail.jsonl` (git-ignored); they are never sent locally. The Playwright tests read them there. In production the console sends over SMTP (`packages/email`, ADR 014: Gmail with an app password until the owner has a domain). When the live console sends real email, run its smoke test with `SMOKE_EMAIL=<an inbox the owner owns>` so its one verification email does not bounce.

## Development machine (checked 2026-12-07)

- macOS 26.6.2 on an **Intel** Core i5 (x86_64), 16 GB RAM.
- Node 26.14.0 and npm 11.21 in `~/.local/bin` (first on `PATH`). No pnpm or corepack; use npm workspaces.
- PostgreSQL 18.7 via Postgres.app; start it after a reboot. Databases `ezauth_dev` and `ezauth_test` exist (2026-12-07); the local `.env` (git-ignored) points at them.
- Homebrew is Tier 3 on this Mac (builds from source): prefer official vendor builds, and ask before installing anything.
- Google Chrome is installed; Playwright uses it locally (`channel: "chrome"`) instead of downloading browsers.
- `gh` is signed in to the owner's GitHub account.

## Where things are

| Need | File |
|---|---|
| Scope, requirements, owner decisions | [docs/PRD.md](docs/PRD.md) |
| Components, tenant runtime, OIDC profile, Vercel limits, versions, ADRs | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Threat model, controls, secrets | [docs/SECURITY.md](docs/SECURITY.md) |
| Schema and isolation | [docs/DATABASE.md](docs/DATABASE.md) |
| Phases and status | [docs/ROADMAP.md](docs/ROADMAP.md) |
| Tokens, components, layouts | [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) |

## Communication

The owner writes in Indonesian; reply in Indonesian. Documents, code and commit messages are in English.
