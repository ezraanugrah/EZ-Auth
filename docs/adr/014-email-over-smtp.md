# ADR 014 — Email over SMTP (Gmail for now)

- **Status:** accepted on 2026-12-07 (the owner chose "Gmail SMTP dulu"); implemented for the console in Phase 2.1.
- **Related:** [ADR 013](013-console-sign-in.md) · [PRD D5](../PRD.md#10-decisions-for-the-owner) · [Security §3.4](../SECURITY.md) · Roadmap 2.1 and 4.3 · code in `packages/email` and `apps/console/lib/server.ts`

## Context

Developers who sign up on the live console must open a verification link before they can sign in (ADR 013). Until now production sent no email, so nobody could finish a sign-up on the live site. The plan was Resend, but Resend can only email other people from a verified domain, and the owner has no domain yet (decision D5). The owner chose to start with Gmail.

## Decision

- **SMTP, not a provider SDK.** `packages/email` sends over SMTP with `nodemailer` 10.6.4 (MIT-0, no dependencies, maintained). Gmail, Resend (`smtp.resend.com`), Amazon SES and most other providers accept SMTP. Moving from Gmail to Resend later only changes environment variables.
- **Configuration.** These are production variables of `ezauth-console`:
  - `SMTP_HOST`, for example `smtp.gmail.com`;
  - `SMTP_PORT`, 465 by default;
  - `SMTP_USER`, the Gmail address;
  - `SMTP_PASSWORD`, a Gmail app password, stored as a sensitive variable;
  - `EMAIL_FROM`, optional, `EZ Auth <SMTP_USER>` by default.

  When none of them is set, production sends nothing and logs a warning. A partial setup is an error that names the missing variables, never their values.
- **Transport security.**
  - Port 465 uses TLS from the start. Any other port must upgrade with STARTTLS (`requireTLS`), so nothing is ever sent in clear text.
  - TLS 1.2 or later is required, and certificates are checked.
  - The SMTP conversation is never logged.
  - File and URL access are off, because messages have no attachments.
- **Timing.** Better Auth's `advanced.backgroundTasks` hands each email to `waitUntil` from `@vercel/functions`. The answer goes out first, and the function stays alive until the email is sent. A sign-up for a new address therefore takes as long as one for a known address: the mail server's delay cannot reveal which addresses have accounts. A test proves that answers do not wait for the mail server.
- **Failures.** A failed send is logged as `Email delivery failed (<SMTP code> <response code> <command>)`, for example `EAUTH 535 AUTH PLAIN`. The log never contains the address, the link or the password.
- **Templates.** `renderAuthEmail` writes the verification and reset emails as plain text plus a small HTML version with inline styles. The product name and the link are escaped, only `http(s)` links are accepted, and header values are kept on one line. Messages carry `Auto-Submitted: auto-generated`, so mail servers do not send out-of-office replies to them.
- **Local development and tests send nothing.** Emails go to the development mailbox `.ezauth-dev/mail.jsonl`, whatever the SMTP variables say, so tests never email `example.com` addresses.

## Limits and risks (accepted for development)

- **Gmail's limits.** Google limits a personal account to about 500 recipients a day (2,000 with Google Workspace) and may pause sending when it sees abuse. The console's per-IP limit of 5 sign-ups an hour slows abuse, but many IP addresses could still use up the daily quota. This is acceptable for a development deployment and not for a launch.
- **The owner's address is the sender.** Emails come from the owner's Gmail address, and replies go there.
- **Only the console sends for now.** The hosted auth app still sends nothing for project users. Task 4.3 reuses `packages/email` there, with a project's name in the templates.

## Later

Before launch (Roadmap 8.1), switch to Resend or another provider on the owner's domain (D5): set the `SMTP_*` variables to the provider's values and `EMAIL_FROM` to an address on the domain, with SPF, DKIM and DMARC.

## Evidence

- `packages/email/src/email.test.ts`, 12 tests:
  - configuration, including errors that name variables without values;
  - TLS options;
  - escaping and refusal of non-http(s) links;
  - the message sent through a nodemailer JSON transport;
  - failures that keep only the SMTP code.
- `apps/console/lib/auth.test.ts`: answers do not wait for a mail server that has not replied. Removing the option makes the test fail.
- Live delivery through Gmail: checked once the owner has set the variables (Roadmap 2.1).
