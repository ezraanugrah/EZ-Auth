import { Button } from "@ezauth/ui"
import Link from "next/link"

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-8 px-6 py-16">
      <p className="text-lg">
        <span className="font-semibold">EZ</span> Auth
      </p>
      <div className="flex flex-col gap-4">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Authentication made easy.</h1>
        <p className="max-w-xl text-text-muted">
          Hosted sign-in, user management and standard OpenID Connect for every project you build with GitHub,
          Vercel and Next.js.
        </p>
      </div>
      <p className="w-fit rounded-full border border-border px-3 py-1 text-sm text-text-muted">
        In development: developer accounts work; projects come next
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/sign-up">Create an account</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/sign-in">Sign in</Link>
        </Button>
        <Button asChild variant="ghost">
          <a href="https://github.com/ezraanugrah/EZ-Auth">Follow the plan on GitHub</a>
        </Button>
      </div>
    </main>
  )
}
