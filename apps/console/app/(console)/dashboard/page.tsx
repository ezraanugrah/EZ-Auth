import { Badge, Card, CardDescription, CardHeader, CardTitle, PageHeader } from "@ezauth/ui"
import type { Metadata } from "next"
import Link from "next/link"
import { requireSession } from "../../../lib/server"

export const metadata: Metadata = { title: "Overview" }

// Steps with a link work today; the last one needs the hosted sign-in pages (Roadmap 4.2).
const steps: { title: string; description: string; href?: string }[] = [
  {
    title: "Create a project",
    description: "A project holds the users, sign-in methods, branding and keys of one of your apps.",
    href: "/projects/new",
  },
  {
    title: "Register your app",
    description: "Add your app's redirect URL and get a client ID and secret for OpenID Connect.",
    href: "/projects",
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
        description="Your account is ready. Here is how your apps sign users in with EZ Auth."
      />
      <section aria-labelledby="next-steps" className="grid gap-4">
        <h2 id="next-steps" className="text-lg font-semibold">
          Next steps
        </h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {steps.map((step, index) => (
            <li key={step.title}>
              <Card className={step.href ? "relative h-full transition-colors hover:bg-surface" : "h-full"}>
                <CardHeader className="pb-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-text-muted">Step {index + 1}</span>
                    {step.href ? null : <Badge>Coming soon</Badge>}
                  </div>
                  <CardTitle>
                    {step.href ? (
                      <Link href={step.href} className="after:absolute after:inset-0">
                        {step.title}
                      </Link>
                    ) : (
                      step.title
                    )}
                  </CardTitle>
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
