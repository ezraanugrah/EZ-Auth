# ADR 013 — Console sign-in

- **Status:** accepted; implemented in Phase 2.1 (2026-12-07).
- **Related:** [Architecture §3.2](../ARCHITECTURE.md#32-console-appsconsole) · [Security §3.1, §3.2, §3.6](../SECURITY.md) · ADR 002 · code in `apps/console/lib/auth.ts`

## Context

Developers sign in to the console with email and password, or with GitHub (PRD FR-DEV-01, FR-DEV-02). The console is single-tenant: it has one user pool, stored in the `console` tables. Project instances are built only by `packages/tenancy`, and the console's instance is not one of them.

## Decision

`apps/console/lib/auth.ts` builds one ordinary Better Auth 1.7.29 instance:

- **Secret.** It is derived from `EZAUTH_SECRET` with HKDF, using salt `console` and context `better-auth-secret:v1`. The console therefore needs the same master secret as the hosted auth app: it will create project OAuth clients in process (ADR 002, finding 4). A project's salt is its UUID, so the console's derived secret can never equal a project's.
- **Email and password.**
  - Passwords are hashed with Argon2id (`@ezauth/crypto/password`) and must be 8–128 characters.
  - Sign-in requires a verified email. With this setting, Better Auth also answers a sign-up for a known email exactly like a new one.
  - Reset links expire after one hour, and a reset revokes every session.
  - The resend and reset endpoints answer the same for unknown emails.
- **GitHub.** The provider is on only when `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are set.
  - Implicit linking requires both emails to be verified (`requireLocalEmailVerified`). This blocks the pre-registration takeover, where someone registers a victim's address with a password and waits for the victim to sign in with GitHub. A test proves it.
  - GitHub's tokens are stripped before the account row is written, because the console never calls GitHub afterwards.
- **Cookies.** On HTTPS the session cookie is `__Host-ez_console.session_token`: `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/` and no `Domain`. Better Auth would add `__Secure-`, so `useSecureCookies` is off and the prefix is set by hand. Over plain HTTP (local development) the names have no prefix.
- **Rate limits.** Counters are stored in `console.rate_limit`, per IP:
  - sign-in: 10 per minute;
  - sign-up, reset request and verification resend: 5 per hour;
  - reset: 10 per hour.

  Limits are on in production only, so local runs and tests are not throttled. The tests turn them on explicitly.
- **Lazy construction.** `apps/console/lib/server.ts` builds the instance on the first request, so `next build` needs no secrets. Until `DATABASE_URL` and `EZAUTH_SECRET` are set, the auth pages say "Sign-in is not set up yet" and `/api/auth/*` answers 503, instead of failing.
- **Email.** Locally, links are printed and appended to `.ezauth-dev/mail.jsonl` (git-ignored), which the Playwright tests read. Production sends them over SMTP once `SMTP_*` is set, in the background, and never logs a link ([ADR 014](014-email-over-smtp.md)).
- **Teams.** The organization plugin is not enabled yet; it comes with its authorization tests in task 2.2.

## Not done here

- **GitHub sign-in on previews (`oAuthProxy`).** Previews still share the production database with a different secret (Architecture §6.4), and the proxy needs a secret shared across environments. This waits until previews get their own database.
- **Per-email sign-in limits.** These come with the hosted pages (Phase 3) or hardening (Phase 7).

## Evidence

- `apps/console/lib/auth.test.ts`: 7 integration tests against PostgreSQL, with GitHub's endpoints stubbed. They cover:
  - Argon2id hashing, and the 403 before verification;
  - the cookie attributes;
  - identical answers for known and unknown emails;
  - a reset revoking every session, and its token being single-use;
  - the 429 on the 11th sign-in;
  - GitHub sign-in storing no tokens;
  - GitHub refused for an unverified local account. This test fails when the protection is turned off.
- `e2e/console-auth.spec.ts`: the full flow in Chrome (sign up, verify through the mailbox, sign out, sign in, reset), plus axe WCAG 2.2 A/AA on the auth pages in light and dark mode. Runs locally and in CI.
- `apps/console/scripts/smoke.ts`: the same flow over HTTP against a running console. All 8 checks pass locally and against https://ezauth-console.vercel.app (2026-12-07), including the `__Host-` cookie with `Secure`, `HttpOnly` and `Path=/`.
