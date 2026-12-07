# ADR 015 — Projects and applications in the console

- **Status:** accepted on 2026-12-07; implemented in Phase 3 (tasks 3.1, 3.3 and 3.5, first part). The owner approved Phase 3 ("Ya, lanjut Tahap 3") and deferred tasks 2.2 (Teams) and 2.3 (Account settings).
- **Related:** [ADR 002](002-auth-engine-and-tenant-runtime.md) · [ADR 013](013-console-sign-in.md) · [Architecture §5](../ARCHITECTURE.md#5-oauth-21--openid-connect-profile) · code in `apps/console/lib/projects.ts`, `apps/console/lib/server.ts` and `packages/tenancy/src/project-auth.ts`

## Context

The owner's goal is that their own app, on GitHub and Vercel, signs its users in through EZ Auth. For that a developer needs three things from the console:

- a project;
- an application (an OAuth client) with the app's redirect URI;
- the issuer, client ID and client secret to put in the app's environment.

Projects belong to teams (Better Auth's organizations), but the Teams pages (task 2.2) are not built yet.

## Decision

- **Personal teams until task 2.2.**
  - Creating a developer's first project also creates their personal team, with the developer as its owner.
  - The team's slug is `personal-<user ID without dashes>`, so it is unique, and it is found again by slug plus membership.
  - When task 2.2 adds real teams, these teams stay; they are ordinary organizations.
- **Access.**
  - Every project read joins `console.member` on the signed-in developer, so a project of another team does not exist for them: its page answers 404.
  - Soft-deleted projects (`deleted_at`) are never listed.
- **Project creation.** One transaction writes four rows: the team (when new), the project, its settings with password sign-in on, and the audit event `project.created`. The project's `ref` is `p_` plus the last 16 hex characters of a UUIDv7, which is the random part.
- **Applications go through the tenant runtime.**
  - The console builds the same tenant runtime as the hosted auth app, with the same `EZAUTH_SECRET` and database.
  - It registers each client with `createOAuthClient`, the in-process protected registration of ADR 002. The plugin therefore applies its own rules, and the scoped adapter writes `identity.oauth_client` with the project's `project_id`.
  - The console only reads clients itself, always with `project_id`, and never selects the secret column.
- **Client secrets are shown once.**
  - Web applications use `client_secret_basic`; single-page apps use `none` (PKCE only).
  - The plugin stores only a hash of the secret. The console shows the secret once, on the page that confirms the registration, and never again.
  - The audit event `application.created` records the name, type and redirect URIs, never the secret.
- **Redirect URIs.**
  - The console checks them before registration:
    - at most 10, each matched exactly;
    - full `https` URLs;
    - no wildcards, fragments or credentials.
  - Plain `http` is accepted only on loopback hosts (`localhost`, `127.0.0.1`, `[::1]`) of **development** projects, so developers can test their app locally.
  - The plugin refuses `http` redirect URIs for web clients by default. The tenant runtime sets its `allowInsecureRedirectUri` hook to the same rule, so the hosted auth app accepts those URIs in the authorize flow too. Production projects never accept them.
  - Errors from the plugin's own checks are shown in the form as well.
- **Configuration.** Projects need `AUTH_URL`, the hosted auth app's URL, which the issuers are built on. Without it the Projects pages say that projects are not set up on this deployment.

## Consequences

- A developer can create a project, register their app and copy a working `.env.local` and Auth.js provider. Signing users in also needs the hosted sign-in and consent pages (task 4.2).
- The rules of `@better-auth/oauth-provider` apply to clients made in the console exactly as to any other client. The console has no second registration path.
- Rename, soft-delete and restore (3.1), native applications and secret rotation (3.3), and the remaining audit events (3.6) are still to do.
- Tests:
  - `apps/console/lib/projects.test.ts`: the rules, personal teams, access by membership, the secret stored hashed, audit events without secrets, applications scoped by project.
  - `packages/tenancy/src/tenant.test.ts`: loopback `http` accepted for development projects only.
  - `e2e/console-projects.spec.ts`: the whole flow in Chrome with axe, including the secret absent after a reload and a 404 for another developer.
