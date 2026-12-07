# EZ Auth — Product Requirements

**Authentication made easy.**

**Status:** approved by the owner on 2026-12-07 (every proposal accepted).

## 1. Problem

Every new app needs sign-up, sign-in, password resets, social login, sessions and user management. Developers either:

- rebuild it for every project and repeat the same security mistakes, or
- pay a hosted service whose prices grow with users and whose SDKs tie the app to it.

Developers on GitHub, Vercel and Next.js want auth that:

- takes minutes to add,
- follows the standards,
- is cheap to start with,
- they could leave later.

## 2. Vision

One place to run authentication for all of a developer's projects.

1. Create a project in the console.
2. Pick the sign-in methods.
3. Copy the credentials.
4. Connect a Next.js app with any OpenID Connect client, or with our small SDK.

End users get polished, secure hosted pages; developers get user management and audit logs. Because the integration is standard OIDC, nothing about the app is locked to EZ Auth.

## 3. Target users

| Persona | Needs |
|---|---|
| **Indie developer** (primary) — ships side projects and small SaaS on Vercel with Next.js, signs in everywhere with GitHub | Free start, five-minute setup, Next.js example that just works, GitHub and Google login |
| **Small team** — 2–10 developers, a few products | Shared projects with roles, separate development and production, user management, audit log |
| **End user** — a person signing in to one of those apps | Fast, trustworthy sign-in that looks like the app's brand; works on phones; reset and verification emails that arrive |

Inspirations and how EZ Auth differs:

| Product | What we take | Where we differ |
|---|---|---|
| Clerk | Developer experience, project model, polished UI | Standard OIDC integration instead of proprietary SDK components |
| Auth0 | Hosted login, standards, tenants | Much simpler console; free-tier friendly |
| Better Auth | Library quality, plugins (we build on it) | Hosted and multi-project: no auth code in the developer's app |

## 4. Goals and non-goals

**Goals (MVP)**

- G1 — A developer goes from sign-up to a working sign-in in a Next.js app in **under 10 minutes**.
- G2 — Each project is an isolated user pool with its own settings, keys and credentials.
- G3 — Standards-based: OAuth 2.1 and OpenID Connect discovery, so any OIDC client works.
- G4 — Secure by default (see [Security](SECURITY.md)); no home-made cryptography or protocols.
- G5 — Runs on free tiers during development (Vercel Hobby, Neon Free).

**Non-goals (MVP)**

- SAML and enterprise SSO, SCIM, LDAP.
- Billing and paid plans.
- Phone/SMS login.
- Drop-in UI components inside the developer's app (the hosted pages come first).
- Native mobile SDKs (mobile apps can already use OIDC with PKCE).
- Self-hosting package.
- Custom domains per project (planned after the MVP).

## 5. Functional requirements

IDs are referenced in the [Roadmap](ROADMAP.md). **MVP** = Phases 1–6; **Later** = after the MVP.

### 5.1 Developer accounts and teams

| ID | Requirement | When |
|---|---|---|
| FR-DEV-01 | Sign up and sign in to the console with GitHub | MVP |
| FR-DEV-02 | Sign up with email and password, with email verification and password reset | MVP |
| FR-DEV-03 | Create teams, invite members by email, roles owner/admin/member | MVP |
| FR-DEV-04 | See and revoke own sessions; delete own account | MVP |
| FR-DEV-05 | MFA (TOTP, passkeys) for developers | Later (Phase 7) |

### 5.2 Projects and credentials

| ID | Requirement | When |
|---|---|---|
| FR-PRJ-01 | Create, rename and delete projects (soft delete with 7-day restore); environment label development/production | MVP |
| FR-PRJ-02 | Choose sign-in methods per project: email + password, email magic link, GitHub, Google | MVP |
| FR-PRJ-03 | Enter the project's own GitHub/Google OAuth credentials (stored encrypted; secret never shown again) | MVP |
| FR-PRJ-04 | Register applications (OAuth clients): name, type (web, SPA, native), redirect URIs, logout URIs; get the client ID and a client secret shown once; rotate the secret | MVP |
| FR-PRJ-05 | See the project's issuer URL, discovery URL and copy-ready setup snippets (`.env` lines, Auth.js config, `@ezauth/nextjs` config) | MVP |
| FR-PRJ-06 | Branding: logo URL, primary color, light/dark/auto theme, app name on hosted pages | MVP |
| FR-PRJ-07 | Session and token lifetimes within safe limits | MVP |
| FR-PRJ-08 | Create and revoke secret API keys for the Management API (shown once) | MVP |
| FR-PRJ-09 | Rotate the project's signing keys | Later (Phase 7) |
| FR-PRJ-10 | Custom domain for the hosted pages | Later |

### 5.3 End-user authentication (hosted pages)

| ID | Requirement | When |
|---|---|---|
| FR-AUTH-01 | Sign up with email and password; verification email; sign in only after verifying | MVP |
| FR-AUTH-02 | Sign in with email and password, with generic errors and rate limits | MVP |
| FR-AUTH-03 | Forgot password → email link → new password; other sessions revoked | MVP |
| FR-AUTH-04 | Magic link sign-in | MVP |
| FR-AUTH-05 | Sign in with GitHub and Google (the project's own OAuth apps); link to an existing account only when the provider's email is verified | MVP |
| FR-AUTH-06 | Single sign-on across all applications of the same project (one hosted session) | MVP |
| FR-AUTH-07 | Consent screen for third-party applications; first-party applications skip it | MVP |
| FR-AUTH-08 | Sign out from the app signs out of the hosted session (RP-initiated logout) | MVP |
| FR-AUTH-09 | Hosted pages follow the project's branding, are responsive and accessible | MVP |
| FR-AUTH-10 | MFA (TOTP, passkeys), CAPTCHA on suspicious traffic, breached-password check | Later (Phase 7) |
| FR-AUTH-11 | End-user self-service page (profile, password, sessions, connected accounts) | Later |

### 5.4 OAuth 2.1 / OIDC

| ID | Requirement | When |
|---|---|---|
| FR-OIDC-01 | Per-project discovery document and JWKS | MVP |
| FR-OIDC-02 | Authorization code flow with PKCE S256 (required) | MVP |
| FR-OIDC-03 | Token endpoint (code, refresh with rotation), userinfo, revocation, introspection | MVP |
| FR-OIDC-04 | ID tokens signed RS256 with per-project keys; standard claims `sub`, `email`, `email_verified`, `name`, `picture` | MVP |
| FR-OIDC-05 | RP-initiated logout | MVP |
| FR-OIDC-06 | Client credentials for machine-to-machine apps; back-channel logout | Later |

### 5.5 User management

| ID | Requirement | When |
|---|---|---|
| FR-USR-01 | List and search a project's users (email, name, created, last sign-in, methods) | MVP |
| FR-USR-02 | View a user: sign-in methods, sessions, recent events | MVP |
| FR-USR-03 | Revoke sessions, ban/unban, delete a user, resend verification | MVP |
| FR-USR-04 | Management API (`/api/v1`) with the same operations, OpenAPI document | MVP |
| FR-USR-05 | Export users (CSV/JSON, without password hashes) | MVP |
| FR-USR-06 | Webhooks (user created, updated, deleted; signed) | Later |
| FR-USR-07 | Import users from another provider | Later |

### 5.6 Developer integration

| ID | Requirement | When |
|---|---|---|
| FR-INT-01 | Documented setup with Auth.js, Better Auth's generic OAuth plugin and `openid-client` | MVP |
| FR-INT-02 | `@ezauth/nextjs`: route handlers, `auth()` on the server, `proxy.ts` helper, encrypted session cookie | MVP |
| FR-INT-03 | Example Next.js app in the repository, used by the end-to-end tests | MVP |

### 5.7 Audit

| ID | Requirement | When |
|---|---|---|
| FR-AUD-01 | Audit log per project and per team, filterable, kept 365 days | MVP |

## 6. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-SEC | Everything in [Security](SECURITY.md); isolation and OIDC tests pass on every change |
| NFR-PERF | With the database in the same region: p95 under 300 ms for the token endpoint and sign-in API, under 1 s for a hosted page's first load. Cold starts are measured and reported |
| NFR-AVAIL | Development: best effort on free tiers. Launch target (paid plans): 99.9 % monthly |
| NFR-A11Y | WCAG 2.2 AA on hosted pages and the console |
| NFR-I18N | All text in message files; English first (other languages per decision D6) |
| NFR-PORT | Runs on any Node host and any PostgreSQL; no Vercel- or Neon-only features ([Architecture §9](ARCHITECTURE.md#9-avoiding-lock-in)) |
| NFR-MAINT | TypeScript strict, Biome, tests in CI, exact dependency versions, decisions recorded as ADRs |
| NFR-COST | No paid service before the owner approves launch |

## 7. Success measures (after launch)

- Time from console sign-up to the first successful OIDC sign-in in the example app (target under 10 minutes, median).
- Sign-in success rate on hosted pages (target ≥ 98 % excluding wrong passwords).
- Zero cross-project data incidents; zero secrets in the repository.

## 8. Glossary

| Term | Meaning |
|---|---|
| Developer | Someone using the EZ Auth console to add auth to their app |
| Team | Developers sharing projects (Better Auth "organization") |
| Project | One product with its own end users, settings, keys and credentials; the isolation unit |
| Application | An OAuth client inside a project (a web app, SPA or native app) with a client ID |
| End user | A person who signs in to a developer's app through EZ Auth |
| Hosted pages | EZ Auth's sign-in, sign-up, reset and consent pages for a project |
| Issuer | The project's OIDC base URL; everything else is discovered from it |

## 9. Assumptions

- Developers' apps can register exact redirect URIs (true for Vercel production and fixed preview aliases).
- Each developer creates their own GitHub/Google OAuth apps for production. Shared development credentials (like Clerk's) need the owner's own OAuth apps and are a later option.
- Email sending needs a domain the owner controls.

## 10. Decisions for the owner

Answered on 2026-12-07: the owner accepted every proposal below ("Setuju semua usulan"). D7 had no proposal and stays open; until a licence is added, all rights are reserved.

| # | Decision | Proposal (accepted unless noted) |
|---|---|---|
| D1 | User pools: per project (Clerk/Auth0 model) or one global EZ Auth account across all apps | **Per project** |
| D2 | Auth engine | **Better Auth + its OAuth provider plugin behind a tenant runtime**, confirmed by the Phase 1 spike; fallback `oidc-provider` ([Architecture §4](ARCHITECTURE.md#4-tenant-runtime-per-project-isolation)) |
| D3 | Accounts for development | Vercel Hobby (two projects) and Neon Free (Singapore), created or connected by the owner in Phase 1 |
| D4 | Vercel plan for a public launch | Hobby forbids commercial use: **Pro** before customers arrive |
| D5 | Domain | Buy one before Phase 4 ends (needed for email and production URLs). Name and budget are the owner's choice |
| D6 | UI languages | English first; Indonesian as a second language if wanted |
| D7 | Licence of the public repository | **Open:** owner's choice (MIT, Apache-2.0, AGPL-3.0, or none = all rights reserved) |
| D8 | Brand color and logo | Proposed in the [Design System](DESIGN_SYSTEM.md); owner may change |
| D9 | Repository name | Done: renamed from `EZ-Auth.` to `EZ-Auth` on 2026-12-07 (GitHub redirects the old URL) |
