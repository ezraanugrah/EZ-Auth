# ADR 016 — Sign-in methods, social credentials and branding in the console

- **Status:** accepted on 2026-12-08; implemented in Phase 3 (task 3.2). The owner chose to finish this task, defer the rest of Phase 3 and then start Phase 4.
- **Related:** [ADR 009](009-stored-secret-encryption.md) · [ADR 015](015-projects-and-applications.md) · [Design System §5](../DESIGN_SYSTEM.md#5-hosted-pages) · [Security §2](../SECURITY.md) · code in `apps/console/lib/project-settings.ts`, `packages/tenancy/src/settings.ts` (moved from the console in Phase 4.1), `packages/ui/src/lib/color.ts`

## Context

The hosted pages of Phase 4 show each project's sign-in methods with the project's logo and color. The developer sets these in the console first. The schema already had `project_settings.methods`, `project_settings.brand` and `social_connection` (Phase 1.3).

## Decision

- **Two project pages.** A project now has tabs: Setup, Sign-in methods and Branding (`TabNav` in `packages/ui`). Every page and every save checks the session and the developer's team membership on the server, as in ADR 015.
- **Methods.**
  - Email and password, magic link, GitHub and Google are stored as `{ password, magicLink, github, google }` booleans. At least one stays on.
  - GitHub and Google can be on only while their credentials are saved. Removing the credentials turns the provider off in the same transaction, and is refused when no other method is on.
  - The form sends what the switches show (a hidden field per method that is on), and the server checks every rule again.
- **One transaction per save.** Each save:
  - locks the project's `project_settings` row (`SELECT … FOR UPDATE`), so two saves cannot interleave, for example to leave a provider on without credentials;
  - bumps `project.config_version`, so the tenant runtime builds a fresh instance on the next request (password sign-in off takes effect at once);
  - writes an audit event without secrets: `project.sign_in_methods_updated`, `project.social_connection_saved` (provider, client ID, whether the secret changed), `project.social_connection_removed` and `project.branding_updated`.
- **Social credentials.**
  - The page shows the callback URL to register with the provider: `<AUTH_URL>/p/<ref>/callback/<provider>`, Better Auth's social callback under the project's base path.
  - The client ID is public and shown. The client secret is write-only: it is encrypted (ADR 009), never selected for a page, and never returned in a form's state, not even after an error.
  - Saving again with an empty secret keeps the stored one.
  - Both values must be printable ASCII without spaces (at most 256 and 512 characters), which is what GitHub and Google issue.
- **Branding.** Developers set no HTML, CSS or scripts (Security §2), only:
  - a **logo URL**: `https` only, no user name or password, at most 2,000 characters. The server never fetches it; it is only ever an `<img>` source, loaded with `referrerPolicy="no-referrer"`;
  - a **primary color**: `#rrggbb` (`#rgb` and capitals are normalised). The button text is white or the tokens' near-black (`#09090b`), whichever contrasts more. A color where neither reaches 4.5:1 is refused, about the mid-greys such as `#777777`. The rule lives in `packages/ui/src/lib/color.ts`, so the form, the server and the hosted pages use the same function;
  - a **theme**: auto (the user's system setting), light or dark.

  Stored values are checked again when they are read, and anything that fails is dropped.
- **Applying a brand.** `brandVariables(color)` returns the CSS variables for a container: `--accent`, `--accent-fg` and `--accent-hover`. The hover color mixes the brand color away from the text color, so contrast only grows. The theme is the design system's `light` or `dark` class on the same container.
- **Preview.** The Branding page shows the hosted sign-in card (`AuthCard`, `SocialButton`, `Divider` and the form controls from `packages/ui`) with the form's current logo, color, theme and the project's methods, before saving. It is `inert`: nothing in it can be focused, and screen readers skip it.

## Consequences

- The settings the hosted pages need exist before the pages do. Phase 4 reads them, through the tenant runtime's project loader, which already reads `methods.password`.
- The focus ring and links still use the EZ Auth accent. A brand color is checked against the button text only: a pale brand color would not give a 3:1 focus ring or 4.5:1 link text on every background. Phase 4 keeps focus and link colors on the design tokens.
- When the console gets a Content Security Policy, the preview needs `img-src https:` for developers' logos. The hosted pages will need the same.
- Teams (task 2.2) will decide which roles may change these settings; until then every team is a personal team with one owner.
- Tests:
  - `apps/console/lib/project-settings.test.ts` (PostgreSQL and the real tenant runtime): rules, config version, the runtime refusing password sign-up when it is off, encryption at rest, no secret in reads or audit events, removal, branding;
  - `packages/ui/src/lib/color.test.ts`: contrast and the variables;
  - `e2e/console-project-settings.spec.ts` (Chrome, axe): both pages, the secret absent after saving and after a reload, removal through the dialog, the live preview, another developer refused with 404.
