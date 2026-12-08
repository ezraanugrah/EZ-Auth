/**
 * The emails EZ Auth sends for sign-in flows: a subject, a plain-text body and a small HTML body with inline
 * styles (email clients ignore style sheets). Everything that comes from outside is escaped here.
 */

export type AuthEmailKind = "verify-email" | "reset-password" | "magic-link"

export interface AuthEmailInput {
  kind: AuthEmailKind
  /** Who the email is from, as the reader knows it: "EZ Auth" for the console, later a project's name. */
  productName: string
  /** The verification, reset or sign-in link: a bearer secret, so it is only ever put in the email itself. */
  url: string
  /** How long the link works, as configured in the auth instance. */
  expiresInMinutes: number
}

export interface RenderedEmail {
  subject: string
  text: string
  html: string
}

const copy: Record<
  AuthEmailKind,
  {
    subject: (product: string) => string
    heading: string
    intro: (product: string) => string
    action: string
    ignore: string
  }
> = {
  "verify-email": {
    subject: (product) => `Verify your email for ${product}`,
    heading: "Verify your email",
    intro: (product) => `Confirm this email address to finish creating your ${product} account.`,
    action: "Verify email",
    ignore: "If you did not create an account, you can ignore this email.",
  },
  "reset-password": {
    subject: (product) => `Reset your ${product} password`,
    heading: "Reset your password",
    intro: (product) => `Someone asked to reset the password of your ${product} account.`,
    action: "Choose a new password",
    ignore: "If that was not you, you can ignore this email. Your password stays the same.",
  },
  "magic-link": {
    subject: (product) => `Sign in to ${product}`,
    heading: "Sign in",
    intro: (product) => `Use this link to sign in to ${product}. It works once.`,
    action: "Sign in",
    ignore: "If you did not ask for this link, you can ignore this email. Nobody can sign in without it.",
  },
}

/** Escapes text for HTML content and double- or single-quoted attribute values. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

/** Control characters (line breaks included) never reach a header such as the subject. */
function singleLine(value: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: removing control characters is the point.
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()
}

function lifetime(minutes: number): string {
  if (minutes % 60 === 0) {
    const hours = minutes / 60
    return hours === 1 ? "1 hour" : `${hours} hours`
  }
  return minutes === 1 ? "1 minute" : `${minutes} minutes`
}

export function renderAuthEmail(input: AuthEmailInput): RenderedEmail {
  const link = new URL(input.url)
  if (link.protocol !== "https:" && link.protocol !== "http:") {
    throw new Error("Email links must be http(s) URLs")
  }
  const url = link.href
  const product = singleLine(input.productName)
  const text = copy[input.kind]
  const expires = `The link expires in ${lifetime(input.expiresInMinutes)}.`

  const plain = [
    text.heading,
    "",
    text.intro(product),
    "",
    `${text.action}: ${url}`,
    "",
    expires,
    text.ignore,
    "",
    `— ${product}`,
  ].join("\n")

  const p = escapeHtml(product)
  const href = escapeHtml(url)
  const muted = "margin:0 0 8px;font-size:14px;line-height:1.5;color:#52525b"
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(text.subject(product))}</title>
</head>
<body style="margin:0;padding:24px;background:#f4f4f5;color:#18181b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<div style="max-width:480px;margin:0 auto;padding:32px;background:#ffffff;border:1px solid #e4e4e7;border-radius:12px">
<p style="margin:0 0 24px;font-size:14px;font-weight:600">${p}</p>
<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3">${text.heading}</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.5">${escapeHtml(text.intro(product))}</p>
<p style="margin:0 0 24px"><a href="${href}" style="display:inline-block;padding:12px 20px;background:#18181b;color:#ffffff;border-radius:8px;font-size:16px;font-weight:600;text-decoration:none">${text.action}</a></p>
<p style="${muted}">${expires} If the button does not work, open this address:</p>
<p style="margin:0 0 24px;font-size:14px;line-height:1.5;word-break:break-all"><a href="${href}" style="color:#18181b">${href}</a></p>
<p style="${muted}">${text.ignore}</p>
</div>
</body>
</html>
`
  return { subject: text.subject(product), text: plain, html }
}
