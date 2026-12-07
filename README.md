# EZ Auth

**Authentication made easy.**

> **Status: Phase 1 — foundations (in progress).** The plan was approved on 2026-12-07. A development deployment runs on Vercel: the [console](https://ezauth-console.vercel.app) (landing page only) and the [hosted auth app](https://ezauth-auth.vercel.app), which has each project's OIDC endpoints but no sign-in pages yet. Progress: [docs/ROADMAP.md](docs/ROADMAP.md).

EZ Auth is a hosted authentication platform for developers who build with **GitHub, Vercel and Next.js**. It is inspired by Clerk, Auth0 and Better Auth.

- **One console for all your projects.** Each project has its own users, sign-in methods, branding, credentials and signing keys.
- **Hosted sign-in pages** for your users: email and password, magic links, GitHub and Google, with your logo and color.
- **Standard OAuth 2.1 and OpenID Connect.** Connect any app with the client library you already use (Auth.js, Better Auth, `openid-client`), or with the small `@ezauth/nextjs` SDK.
- **User management:** search users, revoke sessions, ban, delete and export, in the console or through the Management API.
- **Secure by default:**
  - PKCE is required and redirect URIs must match exactly.
  - Passwords are hashed with Argon2id, and refresh tokens rotate.
  - Every project is isolated, and the cryptography and protocol code come from maintained libraries only.

## How it works

```mermaid
sequenceDiagram
  participant U as End user
  participant A as Your Next.js app
  participant E as EZ Auth (your project)
  U->>A: Open a protected page
  A->>E: Redirect to /authorize (PKCE)
  U->>E: Sign in (password, GitHub, Google…)
  E->>A: Redirect back with a code
  A->>E: Exchange code for tokens
  E-->>A: ID token + access token + refresh token
  A-->>U: Signed in
```

## Planned stack

| Part | Choice |
|---|---|
| Apps | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui |
| Auth engine | Better Auth with its OAuth 2.1 / OIDC provider plugin, one isolated instance per project |
| Database | PostgreSQL with Drizzle ORM (Neon in the cloud, Postgres.app locally) |
| Hosting | Vercel (Hobby during development) |
| Email | Resend, behind an interface |
| Quality | Vitest, Playwright, Biome, GitHub Actions |

Details, versions and the reasons for each choice: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Planned repository layout

```
apps/console        Developer console, landing page, Management API
apps/auth           Hosted sign-in pages and each project's OIDC endpoints
packages/db         Database schema and migrations
packages/tenancy    Builds an isolated auth instance per project
packages/crypto     Wrappers over jose and node:crypto (no custom cryptography)
packages/email      Email sending and templates
packages/ui         Design-system components
packages/config     Shared tooling config and environment validation
packages/nextjs     @ezauth/nextjs SDK
examples/nextjs-app Example app used by the end-to-end tests
```

## Documentation

| Document | What it covers |
|---|---|
| [PRD](docs/PRD.md) | Problem, users, scope, requirements, decisions for the owner |
| [Architecture](docs/ARCHITECTURE.md) | Components, per-project isolation, OIDC profile, Vercel limits, versions, alternatives |
| [Security](docs/SECURITY.md) | Threat model, controls, secrets, vulnerability reporting |
| [Database](docs/DATABASE.md) | Schema, tenant isolation, retention, backups |
| [Roadmap](docs/ROADMAP.md) | Phases with acceptance criteria |
| [Design System](docs/DESIGN_SYSTEM.md) | Tokens, components, console and hosted-page layouts |
| [CLAUDE.md](CLAUDE.md) | Rules for AI assistants working in this repository |

## Security

Please report vulnerabilities privately; see [docs/SECURITY.md](docs/SECURITY.md#reporting-a-vulnerability). Never commit secrets: this repository is public.

## Licence

Not chosen yet (owner decision D7). Until a licence is added, all rights are reserved.
