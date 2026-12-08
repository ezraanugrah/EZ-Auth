/**
 * Words for the errors the auth API and its redirects can report, shared by the console's sign-in pages and
 * the hosted pages. Never says whether an account exists, except to someone who has just proved they own
 * the email at GitHub or Google (`ACCOUNT_NOT_LINKED`).
 */
export function authErrorMessage(error: { code?: string; status?: number } | string | null | undefined) {
  if (!error) return null
  const code = (typeof error === "string" ? error : (error.code ?? "")).toUpperCase()
  const status = typeof error === "string" ? undefined : error.status
  if (status === 429) return "Too many attempts. Wait a few minutes, then try again."
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "Wrong email or password."
    case "EMAIL_NOT_VERIFIED":
      return "Verify your email first. Open the link we sent you, or ask for a new one."
    case "INVALID_EMAIL":
      return "Enter a valid email address."
    case "PASSWORD_TOO_SHORT":
      return "Use at least 8 characters for the password."
    case "PASSWORD_TOO_LONG":
      return "Use at most 128 characters for the password."
    case "INVALID_TOKEN":
    case "TOKEN_EXPIRED":
      return "This link is invalid or has expired. Ask for a new one."
    case "ACCOUNT_NOT_LINKED":
      return "An account with this email already exists. Sign in the way you did before."
    case "ACCESS_DENIED":
      return "Sign-in was cancelled. Try again, or choose another way to sign in."
    case "EMAIL_NOT_FOUND":
      return "That account has no email address we can use. Sign in another way."
    case "STATE_MISMATCH":
    case "PLEASE_RESTART_THE_PROCESS":
      return "The sign-in took too long or was opened in another browser. Try again."
    case "INVALID_SIGNATURE":
      return "This sign-in page has expired. Go back to the app and sign in again."
    default:
      return "Something went wrong. Try again."
  }
}
