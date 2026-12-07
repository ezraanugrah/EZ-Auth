import { Card, CardContent, PageHeader, StatusDot } from "@ezauth/ui"
import type { Metadata } from "next"
import { requireSession } from "../../../lib/server"

export const metadata: Metadata = { title: "Settings" }

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" })

export default async function SettingsPage() {
  const { user } = await requireSession()
  const rows = [
    { label: "Name", value: user.name || "Not set" },
    {
      label: "Email",
      value: (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{user.email}</span>
          <StatusDot status={user.emailVerified ? "success" : "warning"}>
            {user.emailVerified ? "Verified" : "Not verified"}
          </StatusDot>
        </span>
      ),
    },
    { label: "Member since", value: dateFormat.format(new Date(user.createdAt)) },
  ]
  return (
    <>
      <PageHeader title="Settings" description="Your EZ Auth account." />
      <section aria-labelledby="profile" className="grid gap-4">
        <h2 id="profile" className="text-lg font-semibold">
          Profile
        </h2>
        <Card>
          <CardContent className="p-0">
            <dl className="divide-y divide-border">
              {rows.map((row) => (
                <div key={row.label} className="grid gap-1 px-6 py-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
                  <dt className="text-sm text-text-muted">{row.label}</dt>
                  <dd className="text-sm">{row.value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        <p className="text-sm text-text-muted">
          Changing your name, the list of signed-in devices and deleting your account come in a later update.
        </p>
      </section>
    </>
  )
}
