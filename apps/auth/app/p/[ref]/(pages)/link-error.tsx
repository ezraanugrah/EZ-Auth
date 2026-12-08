import { Alert, AuthCard, authErrorMessage, Button } from "@ezauth/ui"
import type { ReactNode } from "react"

/** An emailed link that was used already, has expired or belongs elsewhere. */
export function LinkError({ error, logo, signIn }: { error: string; logo: ReactNode; signIn: string }) {
  return (
    <AuthCard title="This link does not work" logo={logo}>
      <Alert variant="danger" title={authErrorMessage(error) ?? ""}>
        Sign in to get a new link.
      </Alert>
      <Button asChild>
        <a href={signIn}>Sign in</a>
      </Button>
    </AuthCard>
  )
}
