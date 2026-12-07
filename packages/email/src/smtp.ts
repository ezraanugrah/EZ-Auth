/**
 * Email delivery over SMTP with TLS (ADR 014). Any SMTP provider works: Gmail with an app password today,
 * Resend or another provider later by changing the environment variables only.
 */
import nodemailer, { type SMTPTransportOptions, type Transporter } from "nodemailer"

export interface SmtpConfig {
  host: string
  /** 465: TLS from the start. Any other port must upgrade with STARTTLS, or sending fails. */
  port: number
  user: string
  password: string
  /** The From header, for example `EZ Auth <you@gmail.com>`. */
  from: string
}

export interface OutgoingEmail {
  to: string
  subject: string
  text: string
  html: string
}

export interface Mailer {
  send(email: OutgoingEmail): Promise<void>
  /** Connects and signs in to the SMTP server without sending anything. */
  verify(): Promise<void>
}

/** Thrown when sending fails. The message has the SMTP error code only: no address, link or password. */
export class EmailDeliveryError extends Error {
  override name = "EmailDeliveryError"
}

const SMTP_NAMES = ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"] as const

function invalid(lines: string[]): never {
  throw new Error(`Invalid environment:\n${lines.map((line) => `  ${line}`).join("\n")}`)
}

/**
 * Reads SMTP_HOST, SMTP_PORT (default 465), SMTP_USER, SMTP_PASSWORD and EMAIL_FROM (default
 * `EZ Auth <SMTP_USER>`). Returns undefined when none of them is set. Errors name the variables, never
 * their values.
 */
export function smtpConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): SmtpConfig | undefined {
  const value = (name: string) => env[name]?.trim() || undefined
  const set = SMTP_NAMES.filter((name) => value(name))
  if (set.length === 0 && !value("SMTP_PORT") && !value("EMAIL_FROM")) return undefined
  const missing = SMTP_NAMES.filter((name) => !value(name))
  if (missing.length > 0) invalid(missing.map((name) => `${name}: required to send email over SMTP`))

  const port = Number(value("SMTP_PORT") ?? 465)
  if (!Number.isInteger(port) || port < 1 || port > 65_535) invalid(["SMTP_PORT: must be a port number"])

  const user = value("SMTP_USER") as string
  const from = value("EMAIL_FROM") ?? `EZ Auth <${user}>`
  // biome-ignore lint/suspicious/noControlCharactersInRegex: a header value must not contain control characters.
  if (/[\u0000-\u001f\u007f]/.test(from)) invalid(["EMAIL_FROM: must be a single line"])

  return {
    host: value("SMTP_HOST") as string,
    port,
    user,
    // Passwords are kept as given (Gmail shows app passwords in groups of four: paste them without spaces).
    password: env.SMTP_PASSWORD as string,
    from,
  }
}

/** Transport options: TLS 1.2 or later always, certificates checked, short timeouts for serverless functions. */
export function smtpTransportOptions(config: SmtpConfig): SMTPTransportOptions {
  const implicitTls = config.port === 465
  return {
    host: config.host,
    port: config.port,
    secure: implicitTls,
    // Never send in clear text: without implicit TLS the server must offer STARTTLS.
    requireTLS: !implicitTls,
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true, servername: config.host },
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    // The SMTP conversation (with the password exchange) is never logged.
    logger: false,
    debug: false,
    // Messages carry no attachments: nothing may be read from disk or fetched from a URL.
    disableFileAccess: true,
    disableUrlAccess: true,
  }
}

/** The SMTP error code, response code and command, which say what failed without any message content. */
function safeReason(error: unknown): string {
  if (typeof error !== "object" || error === null) return "unknown error"
  const { code, responseCode, command } = error as Record<string, unknown>
  const parts = [code, responseCode, command].filter(
    (part) => typeof part === "string" || typeof part === "number",
  )
  return parts.length > 0 ? parts.join(" ") : "unknown error"
}

/** A mailer on any nodemailer transport (SMTP in production, a JSON transport in tests). */
export function createMailer(transporter: Transporter, from: string): Mailer {
  return {
    async send(email) {
      try {
        await transporter.sendMail({
          from,
          to: email.to,
          subject: email.subject,
          text: email.text,
          html: email.html,
          // Marks the message as automatic so that mail servers do not send out-of-office replies to it.
          headers: { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All" },
        })
      } catch (error) {
        throw new EmailDeliveryError(`Email delivery failed (${safeReason(error)})`)
      }
    },
    async verify() {
      try {
        await transporter.verify()
      } catch (error) {
        throw new EmailDeliveryError(`SMTP check failed (${safeReason(error)})`)
      }
    },
  }
}

export function createSmtpMailer(config: SmtpConfig): Mailer {
  return createMailer(nodemailer.createTransport(smtpTransportOptions(config)), config.from)
}
