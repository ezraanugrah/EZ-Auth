# ADR 017 — Hosted pages and the hand-off with the OAuth provider

- **Status:** accepted on 2026-12-08; implemented in Phase 4 (tasks 4.1–4.3). The owner approved Phase 4 on 2026-12-08 ("Ya, mulai Phase 4"): their own app should sign its users in through EZ Auth.
- **Related:** [ADR 002](002-auth-engine-and-tenant-runtime.md) · [ADR 014](014-email-over-smtp.md) · [ADR 016](016-sign-in-methods-and-branding.md) · [Architecture §5](../ARCHITECTURE.md#5-oauth-21--openid-connect-profile) · [Security §3.5–3.6](../SECURITY.md) · code in `apps/auth/app/p/[ref]/(pages)/`, `apps/auth/lib/`, `packages/tenancy/src/project-auth.ts`

## Context

An application sends its user to `/p/<ref>/oauth2/authorize`. Without a session, `@better-auth/oauth-provider` redirects to the project's `loginPage` with the authorization request **signed** (HMAC with the project's secret, plus `exp`). When a form on that page sends the request back as `oauth_query`, the provider checks the signature and, once the response sets a session cookie, continues the authorization: the answer is the application's redirect URI with a code. The provider also has a consent page, and its after-sign-in hook removes `prompt=login` (and a satisfied `max_age`) itself.

Four things did not fit as they were:

1. The signature lasts `codeExpiresIn`, the authorization code's lifetime, which is 60 s in our profile. A user who types slowly would be refused.
2. Sign-up needs email verification, and the verification link opens in a new request without `oauth_query`: the provider has nothing to continue.
3. Registration cannot set `skip_consent` or `enable_end_session` (RFC 7591), so every application showed the consent screen and could not use RP-initiated logout.
4. Hosted page paths could shadow Better Auth endpoints under the same base path (`/reset-password`, `/verify-email`).

## Decision

- **Pages** (Next.js pages under `apps/auth/app/p/[ref]/(pages)/`, next to the catch-all API route): `sign-in` (the `loginPage`), `sign-up`, `forgot-password`, `new-password` (the reset link's target), `email-verified` (the verification link's target), `consent` (the `consentPage`) and `signed-in` (no application to return to). Better Auth's `/reset-password` and `/verify-email` stay API routes. Links between pages are plain `<a>` elements, so nothing prefetches the authorize endpoint.
- **Two ways to carry the request.**
  - `sign-in` and `consent` keep the provider's signed request in their address. The provider's client plugin (`oauthProviderClient`) adds it to every form they send.
  - The other pages, and every emailed link, carry `return_to`: the application's original request at the project's authorize endpoint, without the signature. `return_to` is accepted only when it is exactly `/p/<ref>/oauth2/authorize` with a client ID (`safeReturnTo`), so it can never point to another site or project. The authorize endpoint checks the request again (client, exact redirect URI, PKCE) before it sends anyone anywhere.
- **Short signatures, renewed by the page.** Codes keep their 60 s lifetime (Security §2), and so does the signature. Before a form is sent, a page whose signature has less than 15 s left asks `/oauth2/authorize` again with `accept: application/json`. The provider answers `{ url }`: the same page with a fresh signature (the address is replaced in place), or the application's redirect URI if the user is signed in already. The alternative, raising `codeExpiresIn` to the library default of 600 s, would have made every authorization code valid ten times longer.
- **Verification resumes the authorization.** `autoSignInAfterVerification` is on. The verification link leads to `email-verified?return_to=…`, which sends the user to `return_to`: the provider sees the new session and redirects to the application with a code. `prompt=login`, `prompt=create` and `max_age` are removed from the request only when the session is at most 60 s old, which is when the link has just created it, as the provider does after a sign-in. A link opened later, or with an older session, keeps them.
- **Password reset** keeps `return_to` through the email. After the new password is set (every session is revoked), "Sign in" opens `return_to`: the sign-in page with a fresh signature, then the application.
- **First-party applications.** Every application created in the console is the project's own: right after registration, `createOAuthClient` sets `skip_consent` and `enable_end_session` through the instance's scoped adapter. `prompt=consent` still shows the consent page. Third-party applications (and the consent screen by default) come later.
- **Branding.** The layout puts the project's theme class and `brandVariables(color)` on the page container. A brand color replaces only the accent, used by buttons. Links and the focus ring use the new `--link` and `--focus` design tokens, with the same colors as the default accent, so a pale brand color never weakens them (ADR 016). The logo is an `<img>` with `referrerPolicy="no-referrer"`; without a logo the page shows the project's initial on the brand color. Pages are `noindex`.
- **Email (4.3).** `createAuthEmailSender` in `packages/email` serves both apps: the development mailbox locally, SMTP in production when `SMTP_*` is set on the app (ADR 014). Project emails carry the project's name in the subject and text, and are sent after the answer (`waitUntil`).
- **Limits and headers.** Each project now has the hosted rate limits of Security §3.6 per IP (sign-in 10 per minute; sign-up, reset request and verification resend 5 per hour; reset 10 per hour), counted in `identity.rate_limit`. Every `/p/*` response has `Referrer-Policy: no-referrer` and `Cache-Control: no-store`, because those addresses carry signed requests, codes and tokens.

## Consequences

- An application created in the console works end to end with only the hosted pages: sign-up with verification, sign-in, reset and single sign-on across the project's applications. `e2e/hosted-auth.spec.ts` checks it with `openid-client` exchanging each code for tokens.
- A verification link opened on another device signs the user in there; the application's own state (its PKCE verifier and `state` cookie) lives on the first device, so its callback refuses that code. The user signs in again on the first device. Waiting on the first device for the verification is a later improvement.
- In production the hosted auth apps need `SMTP_*` (the owner's settings, as on the console), or sign-up cannot be finished: verification emails are not sent without it.
- JWKS and discovery answers are `no-store`. Clients such as `openid-client` and `jose` keep keys in memory, so this costs one request per cold client.
- Magic link and social sign-in (task 4.4) build on the same `return_to` and email paths. Until then a project with password sign-in off shows that sign-in is not available yet.
