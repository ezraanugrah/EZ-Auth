# EZ Auth — Design System

**Status:** approved 2026-12-07. Base built in Phase 1.6 (2026-12-07) as `packages/ui`, shown at `/dev/catalog` in the console (development only). Blue accent and the keyhole mark accepted (D8).

## 1. Principles

- **Calm and minimal.** Neutral surfaces, one accent color, generous whitespace, no decoration that does not help the task.
- **Trustworthy.** Sign-in pages look stable and familiar. No surprises, no dark patterns, clear about where data goes.
- **Fast to scan.** Short sentence-case labels, one primary action per screen, secrets and IDs in monospace with a copy button.
- **Accessible by default.** WCAG 2.2 AA in every component, not added later.
- **Developer-native.** Looks at home next to GitHub, Vercel and Next.js: neutral greys, Geist type, code blocks that copy cleanly.

## 2. Foundations

Implemented as CSS variables in `packages/ui/src/styles/tokens.css` and exposed to Tailwind CSS 4 through `@theme` (`bg-surface`, `text-text-muted`, `border-border-strong`…). Components use tokens, never raw hex values.

- Each color is written once as `light-dark(<light>, <dark>)`. The theme follows the system; the class `light` or `dark` on `<html>` forces one, and on any container shows that theme inside it (the catalog shows both side by side).
- The tokens are declared on `:root`, `.light` and `.dark`, because Tailwind's compiler rewrites `light-dark()` into variables that resolve where a token is declared.

### 2.1 Color

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#FFFFFF` | `#09090B` | Page background |
| `--surface` | `#FAFAFA` | `#111113` | Cards, sidebars |
| `--muted` | `#F4F4F5` | `#18181B` | Hover, inputs, table stripes |
| `--border` | `#E4E4E7` | `#27272A` | Dividers, card and table borders (decorative) |
| `--border-strong` | `#8A8A93` | `#6B6B73` | Borders of inputs, checkboxes, switches and secondary buttons (≥ 3:1) |
| `--text` | `#09090B` | `#FAFAFA` | Body text |
| `--text-muted` | `#52525B` | `#A1A1AA` | Secondary text, help text |
| `--accent` | `#2563EB` | `#60A5FA` | Primary buttons, links, focus ring |
| `--accent-hover` | `#1D4ED8` | `#93C5FD` | Hover of accent |
| `--accent-fg` | `#FFFFFF` | `#09090B` | Text on accent |
| `--link` | `#2563EB` | `#60A5FA` | Links (same as the accent; a hosted page's brand color never replaces it) |
| `--focus` | `#2563EB` | `#60A5FA` | Focus ring and the focused input's border (same reason) |
| `--success` | `#15803D` | `#4ADE80` | Verified, active |
| `--warning` | `#B45309` | `#FBBF24` | Expiring, attention |
| `--danger` | `#DC2626` | `#F87171` | Destructive actions, errors |
| `--danger-fg` | `#FFFFFF` | `#09090B` | Text on danger (white on the dark-theme red would be 2.8:1) |

- One accent (blue, proposed): trust and clarity, and it reads well on both themes.
- Text tokens meet 4.5:1 and control borders and the focus ring 3:1 against their backgrounds. `packages/ui/src/styles/tokens.test.ts` checks all 23 pairs in both themes (46 checks).
- Status is never shown by color alone: an icon or a word goes with it.

### 2.2 Typography

- **Geist Sans** for UI and **Geist Mono** for IDs, keys, URLs and code (SIL Open Font License, self-hosted with `next/font`, no requests to font CDNs).
- Scale (px / line height): 12/16 caption · 14/20 body small (console default) · 16/24 body (hosted pages) · 20/28 title · 24/32 page title · 30/36 hero.
- Weights 400, 500 and 600 only. Numbers in tables use tabular figures.

### 2.3 Space, shape, depth, motion

| Item | Value |
|---|---|
| Spacing | 4 px grid: 4, 8, 12, 16, 24, 32, 48, 64 |
| Radius | 6 px controls · 10 px cards and menus · 14 px dialogs and the hosted sign-in card · full for avatars and pills |
| Borders | 1 px `--border`; focus ring 2 px `--focus` with 2 px offset |
| Shadow | Only on overlays (menus, dialogs, toasts): one soft shadow; cards use borders, not shadows |
| Motion | 150–200 ms ease-out for overlays and toasts; none for layout; disabled under `prefers-reduced-motion` |
| Icons | Lucide, 16 px in the console and 20 px on hosted pages, stroke 1.75 |

### 2.4 Layout

- Console content max width 1120 px; tables may go full width.
- Breakpoints: 640, 768, 1024, 1280 (Tailwind defaults). Console sidebar collapses to a drawer under 1024 px.
- Hosted pages: one centered card, 400 px wide on desktop, full width with 16 px padding on phones.

## 3. Components (`packages/ui`)

Based on shadcn/ui (Radix primitives, copied into the package and adapted), so we own the code and nothing locks us in. **Bold** components exist since Phase 1.6; the others are built in the phase that first needs them.

| Group | Components |
|---|---|
| Actions | **`Button`** (primary, secondary, ghost, destructive; sm/md/lg/icon; loading state), **`DropdownMenu`** |
| Forms | **`Field`** (label, help, error wired with `aria-describedby` and `aria-invalid`), **`Label`**, **`Input`**, **`PasswordInput`** (show/hide), **`Switch`**, **`Checkbox`**, **`Textarea`**, `Select`, `RadioGroup`, `UrlListInput` (redirect URIs) |
| Feedback | **`Alert`**, **`Badge`**, **`StatusDot`** (with text), **`Skeleton`**, **`EmptyState`**, **`Spinner`**, `Toast` |
| Overlays | **`Dialog`**, **`Tooltip`**, **`Sheet`** (drawer from the left), `ConfirmDialog` (type the project name to delete), `Popover` |
| Data | **`Avatar`** (initials, decorative), `Table` (sort, paging, empty state), `KeyValueList`, `Tabs`, `Pagination` |
| Developer | **`CodeBlock`** (copy; syntax highlighting later), **`CopyField`** (read-only value with copy), **`CopyButton`**, `SecretReveal` (secret shown once: warning, copy, "I've saved it" to close), `EnvSnippet` (`.env` lines with copy) |
| Layout | **`PageHeader`** (title, description, actions), **`Card`**, **`Separator`**, **`Logo`**, **`AppShell`** (skip link, top bar, sidebar from 1024 px, content), **`NavSection`** and **`NavLink`** (sidebar links with `aria-current`), **`TabNav`** and **`TabLink`** (a project's pages as tabs, `aria-current`), `Section` |
| Auth | **`AuthCard`**, **`SocialButton`** (GitHub, Google, following each provider's brand rules), **`Divider`** ("or"), `OtpInput` (Phase 7) |

Every component has a light and dark example on the catalog page (`/dev/catalog`, development builds only) and is checked:

- `packages/ui/src/components/components.test.tsx`: accessibility wiring on server-rendered HTML (field descriptions, loading buttons, password toggle, alert roles).
- `e2e/catalog.spec.ts` (Playwright in Chrome, also in CI): axe finds no WCAG 2.2 A/AA violation in either theme, with the page in light and in dark mode, nor in the open dialog and menu; the dialog traps focus, closes with Escape and returns focus; the password toggle works.

## 4. Console

```
┌───────────────────────────────────────────────────────────────┐
│ EZ Auth   [Team ▾]  [Project ▾]                 [?] [Avatar ▾] │
├──────────────┬────────────────────────────────────────────────┤
│ Overview     │ PageHeader: Applications          [New app]    │
│ Setup        │ ┌────────────────────────────────────────────┐ │
│ Users        │ │ Table: name · type · client ID · created   │ │
│ Applications │ └────────────────────────────────────────────┘ │
│ Sign-in      │                                                │
│ Branding     │                                                │
│ API keys     │                                                │
│ Audit log    │                                                │
│ Settings     │                                                │
└──────────────┴────────────────────────────────────────────────┘
```

- **Built in task 2.4:** the top bar has the logo and the account menu (avatar, email, account settings, sign-out); the sidebar lists Overview, Projects, Teams and Settings. The team and project switchers and the project pages (Setup, Users, Applications…) join it in Phases 2.2 and 3. Under 1024 px the sidebar opens as a `Sheet` from a menu button.
- **Setup** is the first page of a new project: issuer, client ID, the `.env` snippet and a three-step checklist (create application → add redirect URI → run the example).
- Destructive actions are grouped in a "Danger zone" section at the bottom of Settings, each behind `ConfirmDialog`.
- Secrets (client secrets, API keys) appear exactly once in `SecretReveal`. Afterwards only the prefix and last four characters are shown.

## 5. Hosted pages

```
        ┌──────────────────────────────┐
        │          [Project logo]       │
        │   Sign in to Acme             │
        │   to continue to Acme Web     │
        │                               │
        │  [ Continue with GitHub   ]   │
        │  [ Continue with Google   ]   │
        │  ───────────  or  ─────────── │
        │  Email     [               ]  │
        │  Password  [            👁]   │
        │                Forgot password?│
        │  [        Continue         ]  │
        │                               │
        │  No account? Sign up          │
        └──────────────────────────────┘
               Secured by EZ Auth
```

- **Project branding:** logo URL, primary color and theme (light, dark, auto). The button text color (white or `#09090b`) is chosen automatically for ≥ 4.5:1 contrast, and a color that cannot reach it is refused in the console. `brandVariables()` in `packages/ui/src/lib/color.ts` turns a color into the accent variables for the page's container; focus rings and links keep the design tokens (`--focus`, `--link`; [ADR 016](adr/016-sign-in-methods-and-branding.md)). Set on the project's Branding page, with a live preview, since task 3.2. The hosted pages apply it since task 4.2 ([ADR 017](adr/017-hosted-pages.md)); without a logo they show the project's initial on the brand color.
- No custom HTML, CSS or scripts from developers (XSS and phishing risk); richer theming is a later, reviewed feature.
- The application name ("to continue to Acme Web") comes from the OAuth client, so users see where they are going.
- Correct `autocomplete` on every field (`email`, `current-password`, `new-password`, `one-time-code`) so password managers and passkeys work.
- Errors appear above the form and next to the field, in words. Wording never reveals whether an account exists.

## 6. Writing

- Sentence case, short, active: "Create application", not "Application Creation".
- Errors say what happened and what to do: "That link has expired. Request a new one."
- Security text is plain, not scary: "Save this secret now. You won't be able to see it again."
- English first; every string lives in message files so more languages can be added (decision D6).

## 7. Brand (proposal, owner decision D8)

- **Name:** EZ Auth. Wordmark "**EZ** Auth": "EZ" in Geist Sans 600, "Auth" in 400.
- **Mark:** a rounded square in the accent color holding a simple keyhole; one color, works at 16 px for the favicon.
- **Tagline:** "Authentication made easy."
