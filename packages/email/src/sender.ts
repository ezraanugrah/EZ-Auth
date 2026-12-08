/**
 * How the apps deliver their sign-in emails (ADR 014). Locally (and in tests) they go to the development
 * mailbox, a JSON-lines file the end-to-end tests read, and are never sent. In production they go over SMTP
 * when it is configured. Links are bearer secrets: they are never logged in production, and neither are
 * the addresses.
 */
import { appendFile, mkdir } from "node:fs/promises"
import { dirname } from "node:path"
import type { Mailer } from "./smtp.ts"
import { type AuthEmailKind, renderAuthEmail } from "./templates.ts"

export interface AuthEmail {
  kind: AuthEmailKind
  to: string
  url: string
  /** Who the email is from, as the reader knows it: "EZ Auth" for the console, a project's name otherwise. */
  productName: string
  expiresInMinutes: number
  /** Extra fields for the development mailbox and log line only (for example the project ref). */
  tags?: Record<string, string>
}

export interface AuthEmailSenderOptions {
  /** True outside production: write to the mailbox instead of sending. */
  development: boolean
  /** The development mailbox file. */
  mailbox: string
  /** The SMTP mailer, when SMTP_* is set. */
  mailer?: Mailer
}

export function createAuthEmailSender({ development, mailbox, mailer }: AuthEmailSenderOptions) {
  return async (email: AuthEmail) => {
    const tags = email.tags ?? {}
    if (development) {
      const where = Object.values(tags).length ? ` (${Object.values(tags).join(", ")})` : ""
      console.info(`[email] ${email.kind} for ${email.to}${where}: ${email.url}`)
      await mkdir(dirname(mailbox), { recursive: true })
      const line = { kind: email.kind, to: email.to, url: email.url, ...tags, at: new Date().toISOString() }
      await appendFile(mailbox, `${JSON.stringify(line)}\n`)
      return
    }
    if (!mailer) {
      console.warn(`[email] not sent, SMTP is not configured (${email.kind})`)
      return
    }
    const rendered = renderAuthEmail({
      kind: email.kind,
      productName: email.productName,
      url: email.url,
      expiresInMinutes: email.expiresInMinutes,
    })
    await mailer.send({ to: email.to, ...rendered })
    console.info(`[email] sent (${email.kind})`)
  }
}
