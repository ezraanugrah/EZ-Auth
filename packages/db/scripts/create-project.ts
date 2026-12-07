// Creates a project (and the team that holds it, when missing) until the console can do it (Phase 3).
// Usage: npm run db:create-project -- "<project name>" [team-slug]   (reads the repository's .env when present)
import { parseEnv, z } from "@ezauth/config"
import { newId } from "@ezauth/crypto"
import { eq } from "drizzle-orm"
import { createDb } from "../src/client.ts"
import { consoleTables } from "../src/schema/index.ts"

const env = parseEnv({ DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }) })
const name = process.argv[2]?.trim()
const teamSlug = process.argv[3]?.trim() || "ezauth-dev"
if (!name) throw new Error('Usage: npm run db:create-project -- "<project name>" [team-slug]')

const { db, pool } = createDb(env.DATABASE_URL, { applicationName: "ezauth-create-project" })
try {
  const { organization, project, projectSettings } = consoleTables
  const [team] = await db
    .insert(organization)
    .values({ id: `org_${newId()}`, name: teamSlug, slug: teamSlug })
    .onConflictDoUpdate({ target: organization.slug, set: { slug: teamSlug } })
    .returning({ id: organization.id })
  if (!team) throw new Error("Could not create or find the team")

  // Refs are public: "p_" + 16 lowercase hex characters from a fresh UUIDv7's random part.
  const ref = `p_${newId().replaceAll("-", "").slice(-16)}`
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "project"
  const [created] = await db
    .insert(project)
    .values({ ref, organizationId: team.id, name, slug: `${slug}-${ref.slice(-4)}` })
    .returning({ id: project.id, ref: project.ref })
  if (!created) throw new Error("Could not create the project")
  await db.insert(projectSettings).values({ projectId: created.id, methods: { password: true } })
  const [check] = await db.select({ ref: project.ref }).from(project).where(eq(project.id, created.id))
  console.info(`Project "${name}" created in team "${teamSlug}": ${check?.ref}`)
} finally {
  await pool.end()
}
