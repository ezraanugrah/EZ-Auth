# EZ Auth — Roadmap

**Status:** Phase 0 approved on 2026-12-07 (the owner accepted every proposal). Phase 1 approved on 2026-12-07; its two preview gaps in task 1.5 were deferred by the owner. Phase 2 in progress (2.1 live, 2.4 done; 2.2 and 2.3 deferred). Phase 3 approved on 2026-12-07; task 3.2 was finished on 2026-12-08, and the owner then deferred the rest of Phase 3: rename, soft-delete and restore (3.1), native applications and secret rotation (3.3), API keys (3.4) and the audit events of those changes (3.6). **Phase 4 in progress** since 2026-12-08 ("Ya, mulai Phase 4"): the owner's goal is that their own app signs its users in through EZ Auth.

Related: [PRD](PRD.md) (requirement IDs) · [Architecture](ARCHITECTURE.md) · [Security](SECURITY.md)

## How we work

- One phase at a time. Each phase starts only after the owner approves the previous one.
- Every task has acceptance criteria before work starts. A task is done when:
  - its tests pass locally and in CI,
  - its criteria are checked (with evidence when a deployment, a browser or email is involved),
  - its docs are updated.
- Anything that costs money, creates an account or changes a cloud setting waits for the owner.
- Security tasks are part of each phase, not saved for the end. Phase 7 hardens what is already there.

```mermaid
flowchart LR
  P0[0 Planning] --> P1[1 Foundations + spike]
  P1 --> P2[2 Developer accounts]
  P2 --> P3[3 Projects + credentials]
  P3 --> P4[4 Hosted auth + OIDC]
  P4 --> P5[5 Next.js integration]
  P5 --> P6[6 User management + API]
  P6 --> P7[7 Security hardening]
  P7 --> P8[8 Launch readiness]
```

Sizes are rough (S ≈ a few days, M ≈ 1–2 weeks, L ≈ 2–3 weeks of focused work).

## Phase 0 — Planning (S) ✅ approved 2026-12-07

| Task | Acceptance criteria |
|---|---|
| 0.1 Inspect the repository | Done: `ezraanugrah/EZ-Auth.` was public and empty (created 2026-12-07); cloned to the Mac, then renamed `EZ-Auth` (D9) |
| 0.2 Documentation | README, CLAUDE.md, PRD, Architecture, Security, Database, Roadmap and Design System written |
| 0.3 Evaluation | Architecture, dependency compatibility, database, auth engine and Vercel limits evaluated, with alternatives and risks |
| 0.4 Owner approval | Done 2026-12-07: "Setuju semua usulan" — every proposal in [PRD §10](PRD.md#10-decisions-for-the-owner) accepted; the licence (D7) stays open |

## Phase 1 — Foundations and the tenancy spike (M)

| Task | Acceptance criteria |
|---|---|
| 1.1 Monorepo ✅ 2026-12-07 | `apps/console`, `apps/auth`, `packages/*` per [Architecture §3](ARCHITECTURE.md#3-components). TypeScript strict; Biome; Vitest. Exact versions in the lockfile (TypeScript 7 or 6 decided by whether `next build` type-checks). `.gitignore` and `.env.example`; env validated with zod at start-up |
| 1.2 CI ✅ 2026-12-07 | GitHub Actions: lint, type-check, tests against a PostgreSQL 18 service, build of both apps, `npm audit`. Actions pinned to SHAs, read-only token. Dependabot for npm and actions. Green on the first push (run 47766906168, 47 s) |
| 1.3 Database package ✅ 2026-12-07 | Drizzle schema for `console` and `identity` ([Database](DATABASE.md)); migrations apply to an empty local database; composite keys present. Evidence: `packages/db` tests (Better Auth's schema check passes; 14 composite foreign keys between identity tables; cross-project rows refused by PostgreSQL), migrations applied to `ezauth_dev` and `ezauth_test`. Decisions: [ADR 005](adr/005-postgresql-with-drizzle.md), [ADR 011](adr/011-database-identifiers.md), ADR 012 |
| 1.4 **Spike: tenant runtime** ✅ 2026-12-07 | All five go/no-go criteria of [Architecture §4.6](ARCHITECTURE.md#46-phase-1-spike-gono-go) pass with evidence. Otherwise the fallback is chosen and recorded. ADR 002 written either way. Status: [ADR 002](adr/002-auth-engine-and-tenant-runtime.md) accepted on all five criteria (`packages/tenancy`: 17 integration tests with two projects, including `openid-client` and Auth.js flows; every `identity` statement names the right project). Criterion 5: `packages/tenancy/scripts/smoke.ts` passes its 14 checks against the Vercel deployment of task 1.5 (Node runtime, `sin1`, Neon Singapore), with timings in ADR 002 |
| 1.5 Cloud setup 🟡 production live 2026-12-07 | The owner creates or connects Vercel (two Hobby projects, region `sin1`) and Neon Free (Singapore). Preview deployments of both apps build from pull requests. Secrets only in Vercel's sensitive env vars. Status: set up with the owner's Vercel account at the owner's request ([Architecture §6.4](ARCHITECTURE.md#64-current-setup)). Projects `ezauth-console` and `ezauth-auth` (Hobby, Node 26, functions in `sin1`), Neon Free `ezauth-db` (Singapore) through Vercel's integration. Both apps are live at https://ezauth-console.vercel.app and https://ezauth-auth.vercel.app, and every push to `main` deploys them. Open, in the Vercel dashboard with the owner: previews still use the production database (no Neon branch per preview yet), and the integration's `DATABASE_URL` is a plain variable, not a sensitive one |
| 1.6 Design system base ✅ 2026-12-07 | Tokens, fonts and the core components of the [Design System](DESIGN_SYSTEM.md) in `packages/ui`, light and dark, with a catalog page in the console (development only). Evidence: 27 components at `/dev/catalog`; token contrast test (23 pairs in both themes); axe in Playwright finds no WCAG 2.2 AA violations in either theme (also in CI); production answers 404 for the catalog |

## Phase 2 — Developer accounts and teams (M)

Requirements: FR-DEV-01…04.

| Task | Acceptance criteria |
|---|---|
| 2.1 Console sign-in 🟡 live 2026-12-07 | **Email and password:**<ul><li>sign-up hashes with Argon2id and requires email verification before sign-in;</li><li>password reset by email revokes the other sessions;</li><li>answers never reveal whether an email has an account;</li><li>per-IP rate limits ([Security §3.6](SECURITY.md#36-rate-limits-initial-values-tuned-in-phase-7)) are counted in `console.rate_limit`.</li></ul>Emails are printed locally and written to a development mailbox file, never sent. Production sends them over SMTP in the background (Gmail with an app password for now, [ADR 014](adr/014-email-over-smtp.md)).<br>**GitHub:** sign-in works locally and in production once the owner's GitHub OAuth app is configured. It never links to an unverified local account, and GitHub tokens are not stored.<br>**Sessions:** stored in `console.session`; on HTTPS the cookie is `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`.<br>**Pages:** sign-in, sign-up, forgot and reset password, verify email, and a protected placeholder dashboard with sign-out (the shell comes in 2.4). axe finds no WCAG 2.2 AA violations.<br>**Evidence:** integration tests against PostgreSQL (GitHub mocked); Playwright end to end, locally and in CI; a smoke test against the Vercel deployment.<br>**Moved:** GitHub sign-in on previews (`oAuthProxy`) waits until previews get their own database (task 1.5).<br>**Status ([ADR 013](adr/013-console-sign-in.md)):**<ul><li>8 integration tests (one proves answers do not wait for the mail server), 12 email tests and the Playwright flow with axe pass locally and in CI;</li><li>`apps/console/scripts/smoke.ts` passes its 8 checks against https://ezauth-console.vercel.app.</li></ul>**Open:**<ul><li>the owner sets the Gmail `SMTP_*` variables on `ezauth-console`, then a real verification email is checked on the live site;</li><li>the owner's GitHub OAuth app.</li></ul> |
| 2.2 Teams ⏸ deferred 2026-12-07 | Deferred by the owner when Phase 3 started; until then each developer has a personal team ([ADR 015](adr/015-projects-and-applications.md)). Create team, invite by email, accept, change role, remove; every action checks the role in the database and has authorization tests |
| 2.3 Account settings ⏸ deferred 2026-12-07 | Deferred by the owner when Phase 3 started. Sessions list with revoke; sign out everywhere; delete account (blocked while sole owner of a team) |
| 2.4 Console shell ✅ 2026-12-07 | Done first in Phase 2, at the owner's request (2026-12-07), because every later console page lives in it.<ul><li>**One shell for every signed-in page:** a top bar with the logo and an account menu (name, email, account settings, sign-out), and a sidebar with Overview, Projects, Teams and Settings. The current page is marked with `aria-current`.</li><li>**Responsive:** under 1024 px the sidebar becomes a drawer opened from a menu button. The drawer traps focus, closes with Escape and closes after navigating.</li><li>**Pages:** Overview lists the next steps; Projects and Teams have empty states that say what they will hold; Settings shows the profile (name, email, verification).</li><li>**Access:** every page checks the session itself (not only the layout) and sends signed-out visitors to sign-in.</li><li>**Accessibility:** a skip link, and banner, navigation and main landmarks. Light and dark follow the system. axe finds no WCAG 2.2 AA violation on any page in either theme, at desktop and phone widths.</li><li>**Components:** `AppShell`, `NavLink`, `Sheet` and `Avatar` live in `packages/ui`, with catalog examples.</li></ul>**Status:** `e2e/console-shell.spec.ts` passes its 8 tests locally and in CI: signed-out redirects from every page, sidebar navigation with `aria-current` and the skip link, the account menu and sign-out, the phone drawer (focus trap, Escape, closes after navigating), and axe on every page in light and dark at 1280 px and 390 px. Unit tests check the skip link, landmarks, `aria-current` and the avatar initials. |

## Phase 3 — Projects and credentials (M)

Requirements: FR-PRJ-01…08, FR-AUD-01 (events recorded).

**Evidence so far:** `apps/console/lib/projects.test.ts` (8 tests against PostgreSQL), the loopback test in `packages/tenancy/src/tenant.test.ts`, and `e2e/console-projects.spec.ts` (2 tests with axe) pass locally (2026-12-07). Task 3.2 added `apps/console/lib/project-settings.test.ts` (8 tests), `packages/ui/src/lib/color.test.ts` and `e2e/console-project-settings.spec.ts` (2 tests with axe) (2026-12-08). **Open on the live console:** the owner's yes to set `AUTH_URL=https://ezauth-auth.vercel.app` on `ezauth-console`, without which its Projects pages say projects are not set up, and a production `EZAUTH_ENCRYPTION_KEYS` there, without which social credentials cannot be saved ([ADR 009](adr/009-stored-secret-encryption.md)).

| Task | Acceptance criteria |
|---|---|
| 3.1 Projects 🟡 create and list 2026-12-07 | Create, rename, soft-delete and restore; immutable `ref`; environment label; only team admins and owners can delete.<br>**Status ([ADR 015](adr/015-projects-and-applications.md)):**<ul><li>done: create (name and environment) in the developer's personal team, list, and open; immutable `ref`; development and production labels; another team's project answers 404;</li><li>deferred by the owner on 2026-12-08: rename, soft-delete and restore, and the role check for deleting.</li></ul> |
| 3.2 Sign-in methods and branding ✅ 2026-12-08 | The owner chose on 2026-12-08 to finish this task, defer the rest of Phase 3 and then start Phase 4.<br>**Sign-in methods** (a project page of their own):<ul><li>email and password, magic link, GitHub and Google can each be turned on or off; at least one stays on;</li><li>GitHub and Google can be turned on only once their credentials are saved;</li><li>a change takes effect in the tenant runtime at once (`config_version` is bumped): with password sign-in off, the project's password sign-up and sign-in answer with an error.</li></ul>**Social credentials** (GitHub and Google):<ul><li>the page shows the callback URL to register with the provider;</li><li>the client ID is shown; the client secret is write-only: encrypted as a JWE with `EZAUTH_ENCRYPTION_KEYS` (ADR 009), never selected for a page, never sent back to the browser, not even after a failed save;</li><li>saving again without a secret keeps the stored one; removing the credentials also turns the provider off, and is refused when it would leave no method on;</li><li>without a valid `EZAUTH_ENCRYPTION_KEYS` the page says social credentials are not set up on this deployment, and the other settings still work.</li></ul>**Branding** (a project page of their own):<ul><li>logo URL (`https` only, no user name or password, at most 2,000 characters; the server never fetches it), primary color (`#rrggbb`) and theme (auto, light, dark);</li><li>the button text is white or near-black, whichever contrasts more; a color where neither reaches 4.5:1 is refused, in the form and on the server;</li><li>a preview of the hosted sign-in page follows the form as it changes, with the project's name and enabled methods.</li></ul>**Everywhere:** every save checks the session and team membership on the server, bumps `config_version` and writes an audit event without secrets. axe finds no WCAG 2.2 AA violation on either page.<br>**Evidence:** integration tests against PostgreSQL (rules, encryption at rest, no secret in reads or audit events, the runtime refusing password sign-in when it is off, another team's project refused) and a Playwright test in Chrome with axe.<br>**Status ([ADR 016](adr/016-sign-in-methods-and-branding.md), [ADR 009](adr/009-stored-secret-encryption.md)):** done locally. `apps/console/lib/project-settings.test.ts` passes its 8 tests against PostgreSQL and the real tenant runtime; `e2e/console-project-settings.spec.ts` passes its 2 tests in Chrome with axe on both pages, the removal dialog and the preview, including the secret absent after saving and after a reload and a 404 for another developer. On the live console it also needs the owner's `AUTH_URL` and `EZAUTH_ENCRYPTION_KEYS` (above). |
| 3.3 Applications 🟡 web and SPA 2026-12-07 | Register web, SPA and native applications; redirect URIs validated (exact, HTTPS except localhost on development projects); client secret shown once; rotate secret.<br>**Status:**<ul><li>done: web and single-page applications registered through the tenant runtime; redirect URIs checked by the console and the provider (loopback `http` on development projects only); the client secret shown once and stored hashed;</li><li>deferred by the owner on 2026-12-08: native applications, secret rotation, editing redirect URIs.</li></ul> |
| 3.4 API keys ⏸ deferred 2026-12-08 | Create (shown once), list by prefix and last four, revoke; hashed at rest |
| 3.5 Setup page 🟡 2026-12-07 | Issuer, discovery URL, client ID and copy-ready snippets for `.env`, Auth.js and `@ezauth/nextjs`.<br>**Status:** the project page shows the issuer, discovery URL, each application's client ID and redirect URIs, a `.env.local` and an Auth.js provider; the `@ezauth/nextjs` snippet comes with Phase 5. |
| 3.6 Audit events 🟡 2026-12-07 | Every change above writes an audit event without secrets; tests check it.<br>**Status:** `project.created` and `application.created` are written and tested without secrets; so are the four events of task 3.2 (`project.sign_in_methods_updated`, `project.social_connection_saved`, `project.social_connection_removed`, `project.branding_updated`). The deferred changes get theirs when they are built. |

## Phase 4 — Hosted authentication and OIDC (L)

Requirements: FR-AUTH-01…09, FR-OIDC-01…05. Approved by the owner on 2026-12-08. Order: 4.1, then 4.2 with 4.3 (the pages need their emails), 4.4, 4.5, 4.6. Each task is committed and pushed when done.

| Task | Acceptance criteria |
|---|---|
| 4.1 Tenant runtime from settings ✅ 2026-12-08 | <ul><li>The project loader reads every sign-in setting in one query: the four methods, the brand (logo URL, color, theme; invalid stored values dropped) and the lifetimes. The parsing rules live in one place that the console and the auth app share.</li><li>An instance is rebuilt when `config_version` changes; turning password sign-in off refuses password sign-up and sign-in at once (test).</li><li>**First-party applications:** every application created in the console skips the consent screen and may use RP-initiated logout (`skip_consent` and `enable_end_session` set through the scoped adapter right after registration, since registration cannot set them). `prompt=consent` still shows the consent page.</li><li>The two-project isolation suite (`packages/tenancy/src/tenant.test.ts`) passes, also in CI.</li></ul>**Status:** done. The rules moved from the console to `@ezauth/tenancy/settings`; `projectLoader` returns `methods` and `brand`. `tenant.test.ts` checks the loader (a non-`true` method and a color failing the contrast rule are dropped), first-party clients going straight to the redirect URI, `prompt=consent` still reaching the consent page, the signed request handed to `/p/<ref>/sign-in` (and refreshed as JSON), sign-in with it returning the code, and a request signed more than 60 s earlier refused. The deployment smoke test expects no consent screen. |
| 4.2 Hosted pages ✅ 2026-12-08 locally | **Pages** under `/p/<ref>/`: `sign-in`, `sign-up`, `forgot-password`, `new-password` (the reset link's target), `email-verified` (the verification link's target), `consent` and `signed-in` (shown when there is no application to return to). None of them shadows a Better Auth endpoint (`/reset-password`, `/verify-email` and the rest stay API routes).<br>**Flow:** an application's `/oauth2/authorize` request without a session lands on `sign-in`. After sign-in the user returns to the application's redirect URI with a code. After sign-up, the verification link signs the user in and returns them to the application. After a password reset, signing in returns them to the application. Unknown or deleted projects answer 404.<br>**Signed request:** the provider signs the authorization request it hands to the pages, and the signature lasts as long as an authorization code (60 s, [Security §2](SECURITY.md)). Before each form is sent, a page whose signature is about to run out asks `/oauth2/authorize` for a fresh one, so slow typing never fails and codes stay short-lived.<br>**Content:** the project's name, logo, color and theme; "to continue to <application>" from the OAuth client; only the enabled methods; generic errors that never say whether an account exists; correct `autocomplete` on every field.<br>**Quality:** responsive (400 px card, full width on phones); axe finds no WCAG 2.2 AA violation on any page in light and dark.<br>**Status ([ADR 017](adr/017-hosted-pages.md)):** done locally. `e2e/hosted-auth.spec.ts` passes its 5 tests in Chrome against both apps: a developer registers an application and sets a brand color in the console; an end user signs up, opens the verification link and lands at the application's redirect URI, whose code `openid-client` exchanges for tokens (`email_verified: true`); signs in again two minutes later by the page's clock (the page renews its signature first) and then gets a code with no sign-in at all (one session per project); resets the password and returns to the application; allows and denies access with `prompt=consent`; the project's dark theme wins over a light system. axe passes on every page. Unit tests check `return_to` (only the project's authorize endpoint). Also: the project's rate limits of Security §3.6, `no-referrer` and `no-store` on `/p/*`, and `--link` / `--focus` tokens so a brand color never weakens links or the focus ring. Open on the live site: the owner's `SMTP_*` on the hosted auth apps (task 4.3). |
| 4.3 Email ✅ 2026-12-08 locally | <ul><li>The hosted auth app sends project emails (verification, reset) with `packages/email`, with the project's name in the subject and text.</li><li>Locally they are printed and written to the development mailbox (`.ezauth-dev/mail.jsonl`) for the tests; in production they go over SMTP when `SMTP_*` is set on the auth app ([ADR 014](adr/014-email-over-smtp.md)), sent after the answer so timing never reveals an account.</li><li>Resend on the owner's domain (D5) before launch.</li></ul>**Status:** `createAuthEmailSender` in `packages/email` serves the console and the hosted auth app (tests: the mailbox locally, SMTP with the project's name in production, a warning without address or link when SMTP is not set). Open: the owner sets `SMTP_*` on `ezauth-auth` and `ez-auth` (Production), then a real verification email is checked on the live site; Resend before launch. |
| 4.4 Social login and magic link | <ul><li>GitHub and Google with the project's own credentials, decrypted only inside the auth app (needs `EZAUTH_ENCRYPTION_KEYS` there); a provider account is linked to an existing user only when the provider says the email is verified.</li><li>Magic link sign-in by email when the project turns it on, returning to the application like a password sign-in.</li></ul> |
| 4.5 OIDC endpoints | Discovery, JWKS, authorize (PKCE required), token, refresh rotation with reuse detection, userinfo, revoke, introspect and end session (RP-initiated logout signs the user out of the hosted session); RS256 per project; each covered by an integration test |
| 4.6 Interoperability | `openid-client` and Auth.js complete the flow through the hosted pages against a deployment; tokens from project A are refused by project B (evidence) |

## Phase 5 — Next.js integration (M)

Requirements: FR-INT-01…03.

| Task | Acceptance criteria |
|---|---|
| 5.1 `@ezauth/nextjs` | Route handlers (sign-in, callback, sign-out), `auth()` for server components and route handlers, `proxy.ts` helper, encrypted cookie (jose), token refresh; unit tests |
| 5.2 Example app | `examples/nextjs-app` signs in through a project with password and GitHub; Playwright test runs in CI against a local stack |
| 5.3 Guides | Setup in under 10 minutes measured on a fresh Next.js app; guides for Auth.js, Better Auth `genericOAuth` and `openid-client` |
| 5.4 Package release (owner) | Publishing to npm needs an npm account and the owner's approval; until then the example uses the workspace package |

## Phase 6 — User management and Management API (M)

Requirements: FR-USR-01…05, FR-AUD-01.

| Task | Acceptance criteria |
|---|---|
| 6.1 Users in the console | List with search and paging, user detail, sessions, revoke, ban, delete, resend verification |
| 6.2 Management API | `/api/v1` with secret keys; the same operations; OpenAPI document generated from zod and checked in tests; rate limited |
| 6.3 Export | CSV/JSON export without password hashes, recorded in the audit log |
| 6.4 Audit log UI | Filter by project, actor, action and date |

## Phase 7 — Security hardening (M)

Requirements: FR-DEV-05, FR-AUTH-10, FR-PRJ-09.

| Task | Acceptance criteria |
|---|---|
| 7.1 MFA | TOTP and passkeys for developers and (per project setting) end users |
| 7.2 Abuse protection | Cloudflare Turnstile on suspicious traffic; breached-password check; rate limits tuned with load tests |
| 7.3 Key rotation | Project signing keys and the stored-secret encryption key rotate without breaking existing tokens |
| 7.4 Database roles | Separate roles for the console and auth apps with least privilege; row-level security reconsidered |
| 7.5 Conformance | OpenID Foundation conformance suite, Basic OP profile, passes against a test project (results recorded) |
| 7.6 Review | Threat model and headers reviewed; dependency audit; findings fixed or recorded |

## Phase 8 — Launch readiness (M, needs the owner's approvals)

| Task | Acceptance criteria |
|---|---|
| 8.1 Domain and URLs | Own domain on Vercel DNS: console, wildcard hosted-auth subdomains, email domain verified |
| 8.2 Plans | Vercel Pro (commercial use), Neon plan with longer restore history, Resend plan as needed |
| 8.3 Operations | Error monitoring, uptime checks, backup and restore rehearsal, incident runbook |
| 8.4 Legal and docs | Privacy policy, terms, documentation site, security policy live |
| 8.5 Custom domains per project | Optional: `auth.customer.com` through Vercel's Domains API |

## Later

Webhooks, user import, organizations for end users (B2B), SAML/enterprise SSO, back-channel logout, client credentials, end-user self-service page, more social providers, more languages, self-hosting guide.
