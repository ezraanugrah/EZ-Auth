export { type AuthEmail, type AuthEmailSenderOptions, createAuthEmailSender } from "./sender.ts"
export {
  createMailer,
  createSmtpMailer,
  EmailDeliveryError,
  type Mailer,
  type OutgoingEmail,
  type SmtpConfig,
  smtpConfigFromEnv,
  smtpTransportOptions,
} from "./smtp.ts"
export {
  type AuthEmailInput,
  type AuthEmailKind,
  escapeHtml,
  type RenderedEmail,
  renderAuthEmail,
} from "./templates.ts"
