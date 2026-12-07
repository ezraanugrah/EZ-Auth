import { Alert } from "@ezauth/ui"

/** Shown when the deployment has no AUTH_URL: projects need the hosted auth app's address for issuers. */
export function ProjectsNotConfigured() {
  return (
    <Alert variant="warning" title="Projects are not set up on this deployment">
      Set AUTH_URL to the hosted auth app&apos;s address (for example https://ezauth-auth.vercel.app) and
      redeploy.
    </Alert>
  )
}
