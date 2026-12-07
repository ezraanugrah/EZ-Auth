import { Badge, Card, CardDescription, CardHeader, CardTitle, PageHeader } from "@ezauth/ui"
import type { Metadata } from "next"
import { requireSession } from "../../../lib/server"

export const metadata: Metadata = { title: "Overview" }

const steps = [
  {
    title: "Create a project",
    description: "A project holds the users, sign-in methods, branding and keys of one of your apps.",
  },
  {
    title: "Register your app",
    description: "Add your app's redirect URL and get a client ID and secret for OpenID Connect.",
  },
  {
    title: "Connect your Next.js app",
    description: "Your users sign in on the project's hosted page and come back to your app signed in.",
  },
]

export default async function OverviewPage() {
  const { user } = await requireSession()
  return (
    <>
      <PageHeader
        title={`Welcome, ${user.name || user.email}`}
        description="Your account is ready. Here is how your apps will sign users in with EZ Auth."
      />
      <section aria-labelledby="next-steps" className="grid gap-4">
        <h2 id="next-steps" className="text-lg font-semibold">
          Next steps
        </h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {steps.map((step, index) => (
            <li key={step.title}>
              <Card className="h-full">
                <CardHeader className="pb-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-text-muted">Step {index + 1}</span>
                    <Badge>Coming soon</Badge>
                  </div>
                  <CardTitle>{step.title}</CardTitle>
                  <CardDescription>{step.description}</CardDescription>
                </CardHeader>
              </Card>
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}
