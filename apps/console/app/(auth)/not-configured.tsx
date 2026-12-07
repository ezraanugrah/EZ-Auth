import { Alert, AuthCard } from "@ezauth/ui"

/** Shown by the auth pages when the deployment has no database or secret yet (see Architecture §6.4). */
export function NotConfigured() {
  return (
    <AuthCard title="Sign-in is not set up yet">
      <Alert variant="warning" title="This deployment has no database or secret configured.">
        Accounts will work here once the owner adds them in Vercel.
      </Alert>
    </AuthCard>
  )
}
