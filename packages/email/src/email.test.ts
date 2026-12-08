import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import nodemailer from "nodemailer"
import { describe, expect, it } from "vitest"
import {
  createAuthEmailSender,
  createMailer,
  EmailDeliveryError,
  renderAuthEmail,
  smtpConfigFromEnv,
  smtpTransportOptions,
} from "./index.ts"

const PASSWORD = "app-password-that-must-never-show"
const gmail = { SMTP_HOST: "smtp.gmail.com", SMTP_USER: "owner@gmail.com", SMTP_PASSWORD: PASSWORD }

describe("smtpConfigFromEnv", () => {
  it("is off when no SMTP variable is set", () => {
    expect(smtpConfigFromEnv({})).toBeUndefined()
    expect(smtpConfigFromEnv({ SMTP_HOST: " ", DATABASE_URL: "postgres://x" })).toBeUndefined()
  })

  it("defaults to port 465 and an EZ Auth sender", () => {
    expect(smtpConfigFromEnv(gmail)).toEqual({
      host: "smtp.gmail.com",
      port: 465,
      user: "owner@gmail.com",
      password: PASSWORD,
      from: "EZ Auth <owner@gmail.com>",
    })
    expect(smtpConfigFromEnv({ ...gmail, SMTP_PORT: "587", EMAIL_FROM: "Ez <a@b.test>" })).toMatchObject({
      port: 587,
      from: "Ez <a@b.test>",
    })
  })

  it("names what is missing or wrong, never a value", () => {
    expect(() => smtpConfigFromEnv({ SMTP_HOST: "smtp.gmail.com" })).toThrow(
      "Invalid environment:\n  SMTP_USER: required to send email over SMTP\n  SMTP_PASSWORD: required",
    )
    expect(() => smtpConfigFromEnv({ EMAIL_FROM: "x@y.test" })).toThrow("SMTP_HOST: required")
    expect(() => smtpConfigFromEnv({ ...gmail, SMTP_PORT: "smtp" })).toThrow("SMTP_PORT: must be a port")
    expect(() => smtpConfigFromEnv({ ...gmail, EMAIL_FROM: "a@b.test\r\nBcc: x@y.test" })).toThrow(
      "EMAIL_FROM: must be a single line",
    )
    try {
      smtpConfigFromEnv({ ...gmail, SMTP_PORT: "0" })
    } catch (error) {
      expect(String(error)).not.toContain(PASSWORD)
    }
  })
})

describe("smtpTransportOptions", () => {
  const config = smtpConfigFromEnv(gmail)
  if (!config) throw new Error("config")

  it("uses TLS from the start on port 465", () => {
    expect(smtpTransportOptions(config)).toMatchObject({ port: 465, secure: true, requireTLS: false })
  })

  it("requires STARTTLS on any other port", () => {
    expect(smtpTransportOptions({ ...config, port: 587 })).toMatchObject({ secure: false, requireTLS: true })
  })

  it("checks certificates, never logs and never reads files or URLs", () => {
    expect(smtpTransportOptions(config)).toMatchObject({
      tls: { minVersion: "TLSv1.2", rejectUnauthorized: true, servername: "smtp.gmail.com" },
      logger: false,
      debug: false,
      disableFileAccess: true,
      disableUrlAccess: true,
    })
  })
})

describe("renderAuthEmail", () => {
  const url =
    "https://ezauth-console.vercel.app/api/auth/verify-email?token=abc.def&callbackURL=%2Fverify-email"

  it("writes the verification email with the link and its lifetime", () => {
    const email = renderAuthEmail({ kind: "verify-email", productName: "EZ Auth", url, expiresInMinutes: 60 })
    expect(email.subject).toBe("Verify your email for EZ Auth")
    expect(email.text).toContain(`Verify email: ${url}`)
    expect(email.text).toContain("The link expires in 1 hour.")
    expect(email.html).toContain(`href="${url.replace("&", "&amp;")}"`)
    expect(email.html).toContain('<html lang="en">')
  })

  it("writes the reset email", () => {
    const email = renderAuthEmail({ kind: "reset-password", productName: "Acme", url, expiresInMinutes: 30 })
    expect(email.subject).toBe("Reset your Acme password")
    expect(email.text).toContain("Choose a new password: ")
    expect(email.text).toContain("The link expires in 30 minutes.")
  })

  it("writes the magic sign-in email with the project's name", () => {
    const email = renderAuthEmail({ kind: "magic-link", productName: "Acme", url, expiresInMinutes: 15 })
    expect(email.subject).toBe("Sign in to Acme")
    expect(email.text).toContain("Use this link to sign in to Acme. It works once.")
    expect(email.text).toContain(`Sign in: ${url}`)
    expect(email.text).toContain("The link expires in 15 minutes.")
  })

  it("escapes names and keeps headers on one line", () => {
    const email = renderAuthEmail({
      kind: "verify-email",
      productName: 'Evil <script>alert("x")</script>\r\nBcc: victim@example.com',
      url: "https://a.test/x?a='\"<>",
      expiresInMinutes: 60,
    })
    expect(email.subject).not.toMatch(/[\r\n]/)
    expect(email.html).not.toContain("<script>")
    expect(email.html).toContain("&lt;script&gt;")
    const hrefs = [...email.html.matchAll(/href="([^"]*)"/g)].map((match) => match[1])
    expect(hrefs).toEqual(["https://a.test/x?a=%27%22%3C%3E", "https://a.test/x?a=%27%22%3C%3E"])
  })

  it("refuses links that are not http(s)", () => {
    expect(() =>
      renderAuthEmail({
        kind: "verify-email",
        productName: "X",
        url: "javascript:alert(1)",
        expiresInMinutes: 60,
      }),
    ).toThrow("http(s)")
  })
})

describe("createMailer", () => {
  it("sends from the configured sender, marked as automatic", async () => {
    const transport = nodemailer.createTransport({ jsonTransport: true })
    const sent: string[] = []
    const original = transport.sendMail.bind(transport)
    transport.sendMail = (async (options: Parameters<typeof original>[0]) => {
      const info = await original(options)
      sent.push(info.message)
      return info
    }) as typeof transport.sendMail
    const mailer = createMailer(transport, "EZ Auth <owner@gmail.com>")
    await mailer.send({ to: "dev@example.com", subject: "Hi", text: "Plain", html: "<p>Html</p>" })

    const message = JSON.parse(sent[0] ?? "{}")
    expect(message.from).toEqual({ address: "owner@gmail.com", name: "EZ Auth" })
    expect(message.to).toEqual([{ address: "dev@example.com", name: "" }])
    expect(message.subject).toBe("Hi")
    expect(message.text).toBe("Plain")
    expect(message.html).toBe("<p>Html</p>")
    expect(message.headers).toMatchObject({ "Auto-Submitted": "auto-generated" })
  })

  it("reports failures by SMTP code only", async () => {
    const failing = nodemailer.createTransport({
      name: "failing",
      version: "1",
      send(_mail, callback) {
        const error = Object.assign(new Error(`535 bad login for owner@gmail.com with ${PASSWORD}`), {
          code: "EAUTH",
          responseCode: 535,
          command: "AUTH PLAIN",
        })
        callback(error, undefined as never)
      },
    })
    const mailer = createMailer(failing, "EZ Auth <owner@gmail.com>")
    const sending = mailer.send({
      to: "dev@example.com",
      subject: "s",
      text: "https://x.test/?token=t",
      html: "",
    })
    await expect(sending).rejects.toBeInstanceOf(EmailDeliveryError)
    await expect(sending).rejects.toThrow("Email delivery failed (EAUTH 535 AUTH PLAIN)")
    const error = await sending.catch((e: Error) => e)
    expect(`${error} ${(error as Error).cause ?? ""}`).not.toMatch(/owner@gmail|token=|app-password/)
  })
})

describe("createAuthEmailSender", () => {
  const email = {
    kind: "verify-email" as const,
    to: "end.user@example.com",
    url: "https://auth.example.com/p/p_abc12345/verify-email?token=secret-token",
    productName: "Acme",
    expiresInMinutes: 60,
    tags: { projectRef: "p_abc12345" },
  }

  it("writes to the development mailbox and never sends locally", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ezauth-mail-"))
    const mailbox = join(dir, "nested", "mail.jsonl")
    const sent: unknown[] = []
    const send = createAuthEmailSender({
      development: true,
      mailbox,
      mailer: { send: async (m) => void sent.push(m), verify: async () => {} },
    })
    await send(email)
    await send({ ...email, kind: "reset-password" })
    const lines = (await readFile(mailbox, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
    expect(lines).toMatchObject([
      { kind: "verify-email", to: email.to, url: email.url, projectRef: "p_abc12345" },
      { kind: "reset-password", to: email.to, url: email.url, projectRef: "p_abc12345" },
    ])
    expect(sent).toEqual([])
    await rm(dir, { recursive: true })
  })

  it("sends over SMTP in production, with the product's name, and skips when SMTP is not set", async () => {
    const sent: Array<{ to: string; subject: string; text: string }> = []
    const mailbox = join(tmpdir(), "ezauth-never-written.jsonl")
    const send = createAuthEmailSender({
      development: false,
      mailbox,
      mailer: { send: async (m) => void sent.push(m), verify: async () => {} },
    })
    await send(email)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.to).toBe(email.to)
    expect(sent[0]?.subject).toBe("Verify your email for Acme")
    expect(sent[0]?.text).toContain(email.url)

    const warnings: string[] = []
    const warn = console.warn
    console.warn = (message: string) => void warnings.push(message)
    try {
      await createAuthEmailSender({ development: false, mailbox })(email)
    } finally {
      console.warn = warn
    }
    // The warning names the kind only: no address, no link.
    expect(warnings).toEqual(["[email] not sent, SMTP is not configured (verify-email)"])
    expect(existsSync(mailbox)).toBe(false)
  })
})
