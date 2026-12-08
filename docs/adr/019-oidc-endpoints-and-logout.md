# ADR 019 — OIDC endpoints, RP-initiated logout and the hosted logout pages

- **Status:** accepted on 2026-12-08; implemented in Phase 4 (task 4.5). The owner asked to go on with Phase 4 on 2026-12-08 ("kerjakan dan lanjutkan").
- **Related:** [ADR 002](002-auth-engine-and-tenant-runtime.md) · [ADR 015](015-projects-and-applications.md) · [ADR 017](017-hosted-pages.md) · [Architecture §5](../ARCHITECTURE.md#5-oauth-21--openid-connect-profile) · [Security §3.1](../SECURITY.md) · code in `packages/tenancy/src/http.ts`, `apps/console/lib/projects.ts`, `apps/auth/app/p/[ref]/(pages)/confirm-sign-out/`, `apps/auth/app/p/[ref]/(pages)/signed-out/`

## Context

`@better-auth/oauth-provider` already serves every endpoint task 4.5 lists, per project: discovery, JWKS, authorize, token, UserInfo, revocation (RFC 7009), introspection (RFC 7662) and end session (OIDC RP-Initiated Logout 1.0). Since task 4.1 every application created in the console may use end session (`enable_end_session`), so its ID tokens carry `sid`. What was missing:

1. Tests for revocation, introspection and end session.
2. A way for a developer to register post-logout redirect URIs. Without one, end session can never send the user back to the application.
3. Pages in the project's brand. For a browser, the provider answers end session with three small HTML pages of its own: "confirm logout", "logged out" and "logout error". They have no styling and no project name, and the provider has no option to replace them.

## Decision

- **The provider decides; the hosted app only changes how the outcome looks.** `handleProjectRequest` (the auth app's entry point for `/p/<ref>/…`) looks at the answers of `/oauth2/end-session` and `/oauth2/end-session/confirm`. When one is one of the provider's HTML pages, recognised by its `data-oidc-logout-*` markers, it answers `303` to the matching hosted page and keeps every `Set-Cookie` header the provider wrote:
  - "confirm logout" goes to `confirm-sign-out`;
  - "logged out" goes to `signed-out`, with `?unregistered=1` when the provider says the requested post-logout URI was not registered;
  - "logout error" goes to `signed-out?error=expired` (a confirmation that is invalid or has expired) or `?error=invalid` (anything else).

  Redirects to the application, JSON answers and every other route pass through unchanged. If an upgrade of the provider changes its markers, the integration tests fail (they run the real provider through `handleProjectRequest`).
- **`confirm-sign-out`** is a plain HTML form (no script needed) that posts `action=confirm` to the provider's `/oauth2/end-session/confirm`. The provider keeps what the application asked for in a signed cookie that only that route receives, so the page never sees or carries the post-logout URI. The provider then ends the session and sends the browser back to the application, or to `signed-out`.
- **`signed-out`** says the user is signed out of the project and offers "Sign in again". A visitor who is still signed in and was not refused goes to `signed-in`. For a refused request it says why; if the user is still signed in, it offers the hosted "Sign out" button.
- **Neither page shadows a Better Auth endpoint.** `/sign-out` is an API route; `/signed-out` and `/confirm-sign-out` are not.
- **Post-logout redirect URIs in the console.** "New application" has an optional list. It is checked like redirect URIs: exact URIs, no wildcard or fragment, https (or http on loopback hosts for development projects), at most 10. The list goes to the provider as `post_logout_redirect_uris` (RFC 7591 metadata) and is shown with the application.
- **What logout ends.** End session deletes the hosted session. The application's access tokens from that session stop working at once: introspection and UserInfo check the session. Following OIDC Back-Channel Logout 1.0 §2.7, the provider revokes refresh tokens without `offline_access` and keeps those with it, so long-lived API access can outlive the browser session. An application that wants its refresh token gone revokes it (RFC 7009) when it signs the user out. The integration test pins this behaviour, so a change in the provider is noticed.

## Consequences

- Applications created before this change have no post-logout redirect URI. End session still signs their users out, but the users stay on `signed-out`. Editing an application is part of the deferred task 3.1/3.3; until then, register a new application.
- Back-channel logout (the provider calling the application) is not offered yet; Architecture §5 lists it for later.
- The marker check is a coupling to the provider's HTML. It is small, in one function, and covered by unit tests and by the integration tests against the real provider.
- Tests:
  - `packages/tenancy/src/tenant.test.ts` (isolation recorder on), new tests:
    - discovery lists the revocation, introspection and end-session endpoints under each project's issuer;
    - introspection and revocation need the client's authentication;
    - a revoked access token is inactive and refused by UserInfo; a revoked refresh token can no longer be used;
    - another project refuses the client;
    - the ID token's `sid` is the session's id;
    - end session with a hint and a registered URI ends the session and returns to the URI with `state`;
    - an unregistered URI is never followed;
    - without a hint, the user confirms first, and a confirmation without its cookie is refused;
    - another project's hint is refused and the session stays.
  - `packages/tenancy/src/http.test.ts`: the five provider pages and their hosted targets, cookies kept; other answers and routes unchanged.
  - `apps/console/lib/projects.test.ts`: the post-logout list is optional, checked, stored and listed.
  - `e2e/hosted-auth.spec.ts` (Chrome, axe):
    - the developer registers a post-logout URI;
    - the application signs the user out with `id_token_hint` and gets them back with its `state`, and the next authorization needs a sign-in;
    - without a hint the user confirms on the branded page;
    - with nowhere to return to, the user ends on `signed-out`.
