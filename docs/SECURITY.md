# EZ Auth — Security

EZ Auth holds other people's users. A mistake here leaks every customer's accounts, so security comes before features in every phase.

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's **private vulnerability reporting** on this repository (Security → Report a vulnerability). We aim to answer within 3 working days. EZ Auth is not in production yet; this policy applies from the first public release.

## 1. Principles

1. **No home-made cryptography or protocols.** Hashing, signing, encryption, OAuth and OIDC come from maintained libraries: Better Auth, `@better-auth/oauth-provider`, `jose`, `openid-client`, `@node-rs/argon2` and `node:crypto`. Our code only calls them.
2. **Secure by default.** PKCE required, exact redirect URIs, email verification on, short tokens, strict headers. A developer can loosen only what is safe to loosen.
3. **Isolation is enforced twice:** by the scoped adapter and by database constraints ([Database §4](DATABASE.md#4-tenant-isolation-in-the-schema)).
4. **Secrets never reach the repository** (it is public), logs, the browser or error messages.
5. **Least privilege** for developers (team roles), API keys (one project), CI tokens and, later, database roles.
6. **Every security claim has a test.**

## 2. Threat model (summary)

| Asset | Threat | Main controls |
|---|---|---|
| End users' passwords | Database leak, offline cracking | Argon2id (OWASP parameters: 19 MiB, 2 iterations, 1 lane, or stronger); breached-password check (optional, Phase 7) |
| End-user accounts | Credential stuffing, brute force | Rate limits per IP and per account; generic "email or password is wrong"; CAPTCHA (Cloudflare Turnstile) on suspicion, Phase 7; MFA, Phase 7 |
| Authorization codes and tokens | Interception, injection, replay | PKCE S256 required; exact redirect URIs; codes single-use, valid ≤ 60 s; refresh rotation with reuse detection; tokens stored hashed |
| ID tokens | Forgery, cross-project use | Per-project RS256 keys; issuer and audience per project; key rotation with overlap |
| Project isolation | One project reading or changing another's users | Scoped adapter, composite foreign keys, per-project secrets and cookies, isolation tests |
| Developer console | Account takeover, then control of all their projects | GitHub sign-in or password with verification; MFA for developers (Phase 7); separate origin from hosted pages; re-authentication for dangerous actions (delete project, rotate secrets) |
| Social and client secrets | Leak from the database or the console | Client secrets hashed and shown once; social credentials encrypted (JWE, versioned key); never sent back to the browser |
| Management API keys | Leak from a developer's repository | Prefix `ez_sk_` (so GitHub secret scanning can be taught the pattern later); hashed at rest; revocable; last-used time shown |
| Hosted pages | XSS, clickjacking, phishing lookalikes | React escaping; strict CSP with nonces; `frame-ancestors 'none'`; no third-party scripts (only Turnstile, when a CAPTCHA is shown); project branding limited to logo URL and color (no custom HTML/CSS) |
| Email links | Token theft, open redirects | Single-use, short-lived tokens; redirect targets limited to the project's registered origins |
| Supply chain | Malicious or vulnerable dependency | Exact versions and lockfile; Dependabot; `npm audit` in CI; few dependencies; GitHub Actions pinned to commit SHAs |
| Our own secrets | Committed to the public repository | `.env*` git-ignored; `.env.example` with placeholders only; GitHub secret scanning with push protection; review before every push |

## 3. Controls in detail

### 3.1 Passwords and accounts

- Argon2id through `@node-rs/argon2`, passed to Better Auth's `password.hash` and `password.verify`.
- Length 8–128; no composition rules (NIST SP 800-63B); optional check against known breached passwords (k-anonymity API) in Phase 7.
- Email verification required before a password account can sign in (projects may relax this only on development projects).
- Password reset revokes all other sessions of that user.
- Sign-in, sign-up and reset answers do not reveal whether an email exists.
- **GitHub and Google (task 4.4, [ADR 018](adr/018-social-sign-in-and-magic-links.md)):** a provider account joins an existing user only when the provider says the email is verified and the user has verified it too; no provider is trusted without that signal, and the emails must match. A new account whose provider email is not verified gets a verification email and no session. Otherwise the page says an account with this email exists, which tells nothing new to someone who has just proved they own that email.
- **Logout (task 4.5, [ADR 019](adr/019-oidc-endpoints-and-logout.md)):** RP-initiated logout follows only a post-logout redirect URI registered for the application (exact match, checked like redirect URIs); any other URI leaves the user on the project's signed-out page. Without an `id_token_hint` for the browser's session the user confirms first: the request is kept in a signed, short-lived cookie that only the confirmation route receives (`SameSite=Lax`), so another site cannot sign a user out with a forged form. A hint signed for another project is refused. The application's access tokens from the ended session stop working at once; `offline_access` refresh tokens outlive the browser session by design (OIDC Back-Channel Logout §2.7), and the application revokes them (RFC 7009) when it signs the user out.
- **Magic links (task 4.4):** a link works once, for 15 minutes, and only its hash is stored. Opening one for an account that never verified its email first removes that account's password, provider links and sessions, so a pre-registered password cannot outlive the real owner's sign-in. A link request answers the same whether or not the email has an account.

### 3.2 Sessions and cookies

| Cookie | Settings |
|---|---|
| Console session | `__Host-` prefix, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/` |
| Hosted-page session for a project | `__Secure-` prefix, name includes the project ref, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/p/<projectRef>` so each project's cookie is sent only to its own pages |

- The console cookie is implemented as specified in Phase 2.1 ([ADR 013](adr/013-console-sign-in.md)). Over plain HTTP (local development) it has no prefix.
- Session tokens are random, stored in the database and revocable (sign out everywhere, ban, password reset).
- Session lifetime per project (default 7 days, sliding), capped at 30 days.
- `SameSite=Lax` is required for OAuth redirects; state-changing endpoints also check `Origin` (Better Auth's trusted origins) and use POST.

### 3.3 OAuth and OIDC

The profile is in [Architecture §5](ARCHITECTURE.md#5-oauth-21--openid-connect-profile). Security-relevant points:

- No implicit or password grants; PKCE S256 for every client.
- Redirect URIs match exactly. `localhost` only on development projects, no wildcards.
- `state` and `nonce` are required and checked.
- Refresh tokens rotate; presenting a used one revokes the whole family.
- End users cannot create, read, update or delete OAuth clients or resources: `clientPrivileges` and `resourcePrivileges` refuse every request. Without them, `@better-auth/oauth-provider` lets any signed-in user manage clients.
- Client registration only works with the initial access token that the tenant runtime holds in memory (random per instance, compared in constant time). Open and session-backed registration answer 401 ([ADR 002](adr/002-auth-engine-and-tenant-runtime.md)).
- Client secrets, access tokens and refresh tokens are stored hashed (the plugin's defaults).
- Access tokens last 15 minutes; ID tokens 1 hour; authorization codes 60 seconds and single-use.
- The OpenID Foundation conformance suite (Basic OP profile) runs against a test project before launch (Roadmap Phase 7).

### 3.4 Keys and secrets

| Secret | Where it lives | Protection |
|---|---|---|
| `EZAUTH_SECRET` (master) | Vercel sensitive env var; `.env` locally | ≥ 32 random bytes; per-project secrets derived with HKDF-SHA-256; rotation plan with versioned derivation |
| `EZAUTH_ENCRYPTION_KEYS` (stored-secret encryption) | Vercel sensitive env var | JWE `dir` + `A256GCM` via `jose`; `kid` per key so old values decrypt while new ones use the newest key |
| Per-project signing keys | `identity.jwks` | Private key encrypted with the project's derived secret; rotation publishes the new key before use and keeps the old public key until its tokens expire |
| OAuth client secrets | `identity.oauth_client` | Hashed; shown once at creation or rotation |
| Management API keys | `console.api_key` | SHA-256 hash of a 256-bit random key; shown once |
| Developers' GitHub/Google client secrets | `console.social_connection` | Encrypted (JWE); decrypted only inside the auth app when building the project's instance, and kept only in that instance ([ADR 018](adr/018-social-sign-in-and-magic-links.md)) |
| End users' GitHub/Google tokens | `identity.account` | Not used by EZ Auth; stored by Better Auth encrypted with the project's derived secret (`encryptOAuthTokens`) |
| Magic link tokens | `identity.verification` | Hashed; single use; 15 minutes |
| `DATABASE_URL`, `SMTP_PASSWORD` (a Gmail app password, ADR 014), GitHub OAuth secret of the console | Vercel sensitive env vars | Separate values for Preview and Production; never prefixed `NEXT_PUBLIC_`. `SMTP_PASSWORD` is set for Production only and can be revoked in the Google account without changing the Gmail password |

Current state on Vercel (2026-12-07, [Architecture §6.4](ARCHITECTURE.md#64-current-setup)):
- `EZAUTH_SECRET` is a sensitive variable with separate values for Production and Preview. All three Production projects (`ezauth-auth`, `ez-auth`, `ezauth-console`) share one value, rotated on 2026-12-07; the only copy outside Vercel is in the owner's macOS Keychain.
- `DATABASE_URL` comes from the Neon integration. It is a plain variable, shared by every environment. Making it sensitive and giving previews their own database branch is open in task 1.5.
- `SMTP_*` (ADR 014) is set by the owner on `ezauth-console`, Production only. The app password never passes through Claude or the repository.
- `EZAUTH_ENCRYPTION_KEYS` is not set yet. Since task 3.2 the console uses it to encrypt projects' GitHub and Google client secrets, and since task 4.4 the hosted auth apps use the same value to decrypt them ([ADR 009](adr/009-stored-secret-encryption.md)); setting it on `ezauth-console`, `ezauth-auth` and `ez-auth` waits for the owner. Without it the console refuses to save social credentials and says so, and the hosted pages offer no GitHub or Google button.

### 3.5 HTTP security headers (both apps)

- `Content-Security-Policy` with per-request nonces, `default-src 'self'`, `frame-ancestors 'none'`, `form-action 'self'` plus the project's registered redirect origins on hosted pages.
- `Strict-Transport-Security: max-age=63072000; includeSubDomains` (add `preload` once on our own domain).
- `Referrer-Policy: no-referrer` on hosted pages (URLs can carry codes); `strict-origin-when-cross-origin` elsewhere. Done for every `/p/*` response of the hosted auth app since task 4.2, with `Cache-Control: no-store`; project logos are loaded with `referrerPolicy="no-referrer"` too.
- `X-Content-Type-Options: nosniff`, `Permissions-Policy` denying camera, microphone, geolocation.
- `Cache-Control: no-store` on every auth response.

### 3.6 Rate limits (initial values, tuned in Phase 7)

| Endpoint | Limit |
|---|---|
| Sign-in | 10 per minute per IP and 5 per 15 minutes per email per project |
| Sign-up, password reset request, verification resend | 5 per hour per IP per project |
| Token endpoint | 60 per minute per client |
| Management API | 100 per minute per API key |

Counters live in Postgres (serverless functions share nothing in memory). The console uses Better Auth's database storage. Each project counts in `identity.rate_limit` with one atomic upsert per request (Better Auth `rateLimit.customStorage`), so concurrent requests cannot all pass a stale read. Vercel's firewall adds IP-level protection in front.

- Since task 4.2 every project applies the per-IP rows (sign-in 10 per minute; sign-up, reset request and resend 5 per hour; reset 10 per hour), counted in `identity.rate_limit` per project ([ADR 017](adr/017-hosted-pages.md)). Since task 4.4 also: magic link requests 5 per hour (each sends an email), magic link openings 10 per minute, GitHub/Google starts 10 per minute ([ADR 018](adr/018-social-sign-in-and-magic-links.md)).
- The console applies the per-IP rows since Phase 2.1 (sign-in 10 per minute; sign-up, reset request and resend 5 per hour), counted in `console.rate_limit`. Per-email limits come later.
- Limits are per IP and the IP comes from `X-Forwarded-For`, which Vercel sets. On any other host, the proxy must set that header and `advanced.ipAddress` must name it. Otherwise every client shares one bucket.

### 3.7 Logging and audit

- Never logged: passwords, tokens, codes, secrets, full cookies, `Authorization` headers. Emails are masked in logs.
- Audit events (sign-ins, failures, password changes, MFA changes, admin actions, key rotations, API key use) go to `console.audit_event`. IP addresses there are stored as keyed hashes.
- Developers see their projects' audit events in the console.

### 3.8 Privacy

- We store only what authentication needs: email, name, image URL, sign-in methods, sessions.
- End users can be deleted by the developer (console or API), with every row removed ([Database §5](DATABASE.md#5-retention-and-cleanup)).
- Export of a project's users for the developer (Phase 6).
- Better Auth's telemetry is turned off explicitly.

## 4. Repository and CI rules

- `.gitignore` covers `.env`, `.env.*` (except `.env.example`), `.vercel/`, keys and dumps.
- The owner turns on **secret scanning with push protection** and **private vulnerability reporting** in the repository settings (free for public repositories).
- CI has a read-only token, actions pinned to SHAs, and no secrets for pull requests from forks.
- CI fails on `npm audit` findings of high or critical severity. Accepted moderate finding (2026-12-07): drizzle-kit 0.31 depends on an old esbuild with a development-server flaw (GHSA-67mh-4wv8-2f99). drizzle-kit only generates migrations on developer machines and in CI, never starts esbuild's server, and is not part of either app. Revisit when drizzle-kit 1.0 is stable.
- Nothing is pushed or deployed during Phase 0. From Phase 1, every push is reviewed for secrets first.

## 5. Security testing

| Level | What |
|---|---|
| Unit | Token lifetimes, redirect URI matching, cookie settings, encryption round-trips, key rotation |
| Integration (real Postgres) | `packages/tenancy/src/tenant.test.ts`: two projects with a shared email. It covers accounts, sessions, deletion, OIDC with `openid-client` and Auth.js, refresh reuse revoking the family, cross-project refusals, and rate limits answering 429. It also checks that every SQL statement to `identity` names the right project |
| End-to-end (Playwright) | The example Next.js app signs in with password and GitHub through a project, refreshes, signs out |
| Conformance | OpenID Foundation conformance suite, Basic OP profile, before launch |
| Review | Threat model revisited at the end of each phase; a security checklist before launch |
