# ADR 009 — Stored secrets encrypted as JWE with versioned keys

- **Status:** accepted; proposed in Phase 0 and implemented in Phase 3 (task 3.2, 2026-12-08) for projects' GitHub and Google client secrets.
- **Related:** [ADR 016](016-sign-in-methods-and-branding.md) · [Security §3.4](../SECURITY.md#34-keys-and-secrets) · [Database §3.1](../DATABASE.md#31-console-schema) · code in `packages/crypto/src/index.ts` (`createSecretBox`) and `apps/console/lib/project-settings.ts`

## Context

A project signs its users in with GitHub or Google through the developer's own OAuth app. The hosted auth app needs that app's client secret in readable form to call the provider, so the secret cannot be hashed like client secrets and API keys are. If the database leaked, plain secrets would let anyone act as the developer's OAuth app.

## Decision

- **Format.** Each secret is stored as a compact JWE: `alg: "dir"`, `enc: "A256GCM"` (authenticated encryption), with the key's ID in the protected header (`kid`). `jose` does the encryption; `packages/crypto` is the only package that calls it (CLAUDE.md, architecture rules).
- **Keys.** `EZAUTH_ENCRYPTION_KEYS` holds comma-separated `kid:<32 random bytes, base64url>` entries, newest first:
  - new values use the newest key;
  - a value decrypts with the key its header names, so after a rotation old values still decrypt;
  - `console.social_connection.key_id` stores the `kid`, so rows still on an old key can be found and re-encrypted before that key is removed (Roadmap 7.3).
- **A separate secret.** These keys are not derived from `EZAUTH_SECRET`. Rotating the master secret (which changes every project's derived secrets) and rotating the encryption keys are independent operations.
- **Where it is used.**
  - The console encrypts when a developer saves credentials and never decrypts: no page selects `client_secret_jwe`.
  - The hosted auth app decrypts when it builds a project's instance (`socialCredentialsLoader`, task 4.4, [ADR 018](018-social-sign-in-and-magic-links.md)), with the same `EZAUTH_ENCRYPTION_KEYS`. Without valid keys it leaves the project's GitHub and Google sign-in off and warns without the value.
- **Missing or invalid keys.** The console treats a missing, placeholder or malformed `EZAUTH_ENCRYPTION_KEYS` as "social credentials are not set up on this deployment": it says so on the page and refuses to save. It never logs the value.

## Consequences

- A copy of the database alone reveals no social client secret. Someone with the database and `EZAUTH_ENCRYPTION_KEYS` can decrypt them, so the keys are sensitive Vercel variables and never sit in the repository. CI has its own throwaway key for its test database.
- Production needs `EZAUTH_ENCRYPTION_KEYS` on `ezauth-console` before developers can save social credentials there, and the same value on the hosted auth apps (`ezauth-auth`, `ez-auth`) before social sign-in works (task 4.4). Setting it is the owner's decision.
- Losing every key makes the stored secrets unreadable; developers would have to enter them again. Rotation keeps the old key until no row uses it.
- Tests: `packages/crypto/src/index.test.ts` (round trip, rotation, tampering, malformed keys, `keyId`); `apps/console/lib/project-settings.test.ts` (the stored value is a JWE that does not contain the secret and decrypts to it, with the key's ID stored).
