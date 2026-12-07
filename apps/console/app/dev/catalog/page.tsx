import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Showcase } from "./showcase.tsx"

export const metadata: Metadata = { title: "Component catalog", robots: { index: false, follow: false } }

/** Every `@ezauth/ui` component in both themes. Development builds only: production answers 404. */
export default function CatalogPage() {
  if (process.env.NODE_ENV === "production") notFound()
  return (
    <main className="mx-auto grid max-w-[1400px] gap-6 px-6 py-10">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Component catalog</h1>
        <p className="text-sm text-text-muted">
          <code className="font-mono">@ezauth/ui</code> in light and dark. Development only. Dialogs and menus
          open in the page&apos;s own theme.
        </p>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        {(["light", "dark"] as const).map((theme) => (
          <section
            key={theme}
            data-theme-section={theme}
            aria-label={`${theme} theme`}
            className={`${theme} grid content-start gap-10 rounded-card border border-border bg-bg p-6 text-text`}
          >
            <h2 className="text-sm font-medium text-text-muted capitalize">{theme} theme</h2>
            <Showcase idPrefix={theme} />
          </section>
        ))}
      </div>
    </main>
  )
}
