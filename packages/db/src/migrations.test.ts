/**
 * Applies the migrations to an empty test database and checks that PostgreSQL itself enforces tenant
 * isolation (docs/DATABASE.md §4): per-project unique keys, composite foreign keys and cascades.
 *
 * Needs TEST_DATABASE_URL (the repository's .env locally, a PostgreSQL 18 service in CI). It drops and
 * recreates the `console`, `identity` and `drizzle` schemas of that database: never point it elsewhere.
 */
import { newId } from "@ezauth/crypto"
import pg from "pg"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { runMigrations } from "./migrate.ts"

const url = process.env.TEST_DATABASE_URL
if (!url && process.env.CI) throw new Error("TEST_DATABASE_URL must be set in CI")

/** The SQLSTATE of a failed query (23505 unique, 23503 foreign key, 23001 restrict violation). */
async function sqlState(query: Promise<unknown>): Promise<string | undefined> {
  try {
    await query
    return undefined
  } catch (error) {
    return (error as { code?: string }).code
  }
}

describe.skipIf(!url)("migrations on an empty PostgreSQL database", () => {
  const client = new pg.Client({ connectionString: url })
  const projectA = newId()
  const projectB = newId()

  const addUser = (projectId: string, email: string, id = newId()) =>
    client
      .query(`insert into identity."user" (id, project_id, name, email) values ($1, $2, 'Test', $3)`, [
        id,
        projectId,
        email,
      ])
      .then(() => id)

  const addSession = (projectId: string, userId: string, id = newId()) =>
    client
      .query(
        `insert into identity.session (id, project_id, user_id, token, expires_at)
         values ($1, $2, $3, $4, now() + interval '1 day')`,
        [id, projectId, userId, newId()],
      )
      .then(() => id)

  const addClient = (projectId: string, clientId: string) =>
    client.query(
      `insert into identity.oauth_client (id, project_id, client_id, redirect_uris)
       values ($1, $2, $3, array['https://app.example.com/callback'])`,
      [newId(), projectId, clientId],
    )

  beforeAll(async () => {
    await client.connect()
    const { rows } = await client.query<{ db: string }>("select current_database() as db")
    if (!rows[0]?.db.endsWith("_test"))
      throw new Error(`Refusing to reset "${rows[0]?.db}": not a *_test database`)
    await client.query("drop schema if exists identity, console, drizzle cascade")
    await runMigrations(url as string)

    await client.query(`insert into console.organization (id, name, slug) values ($1, 'Team', 'team')`, [
      newId(),
    ])
    const { rows: org } = await client.query<{ id: string }>("select id from console.organization")
    for (const [id, ref] of [
      [projectA, "p_aaaaaaaa"],
      [projectB, "p_bbbbbbbb"],
    ]) {
      await client.query(
        `insert into console.project (id, ref, organization_id, name, slug) values ($1, $2, $3, $2, $2)`,
        [id, ref, org[0]?.id],
      )
    }
  })

  afterAll(async () => {
    await client.end()
  })

  it("is idempotent", async () => {
    await expect(runMigrations(url as string)).resolves.toBeUndefined()
    const { rows } = await client.query<{ n: number }>(
      "select count(*)::int as n from drizzle.__drizzle_migrations",
    )
    expect(rows[0]?.n).toBe(2)
  })

  it("creates every table in the console and identity schemas", async () => {
    const { rows } = await client.query<{ schema: string; n: number }>(
      `select table_schema as schema, count(*)::int as n from information_schema.tables
       where table_schema in ('console', 'identity') group by 1 order by 1`,
    )
    expect(rows).toEqual([
      { schema: "console", n: 13 },
      { schema: "identity", n: 13 },
    ])
  })

  it("has project_id NOT NULL on every identity table", async () => {
    const { rows } = await client.query<{ table: string; nullable: string | null }>(
      `select t.table_name as table, c.is_nullable as nullable
       from information_schema.tables t
       left join information_schema.columns c
         on c.table_schema = t.table_schema and c.table_name = t.table_name and c.column_name = 'project_id'
       where t.table_schema = 'identity'`,
    )
    expect(rows.length).toBe(13)
    for (const row of rows) expect(row.nullable, row.table).toBe("NO")
  })

  it("makes every foreign key between identity tables composite on project_id", async () => {
    const { rows } = await client.query<{ name: string; columns: string[]; set_null: string[] | null }>(
      `select con.conname as name,
              array(select a.attname::text from unnest(con.conkey) with ordinality k(n, i)
                    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n order by k.i) as columns,
              array(select a.attname::text from unnest(con.confdelsetcols) k(n)
                    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n) as set_null
       from pg_constraint con
       where con.contype = 'f'
         and con.conrelid::regclass::text like 'identity.%'
         and con.confrelid::regclass::text like 'identity.%'
       order by 1`,
    )
    expect(rows.map((r) => r.name)).toEqual([
      "account_user_fk",
      "oauth_access_token_client_fk",
      "oauth_access_token_refresh_fk",
      "oauth_access_token_session_fk",
      "oauth_access_token_user_fk",
      "oauth_client_resource_client_fk",
      "oauth_client_resource_resource_fk",
      "oauth_client_user_fk",
      "oauth_consent_client_fk",
      "oauth_consent_user_fk",
      "oauth_refresh_token_client_fk",
      "oauth_refresh_token_session_fk",
      "oauth_refresh_token_user_fk",
      "session_user_fk",
    ])
    for (const row of rows) expect(row.columns[0], row.name).toBe("project_id")
    const setNull = Object.fromEntries(
      rows.filter((r) => r.set_null?.length).map((r) => [r.name, r.set_null]),
    )
    expect(setNull).toEqual({
      oauth_access_token_session_fk: ["session_id"],
      oauth_client_user_fk: ["user_id"],
      oauth_refresh_token_session_fk: ["session_id"],
    })
  })

  it("allows the same email in two projects but not twice in one", async () => {
    await addUser(projectA, "same@example.com")
    await addUser(projectB, "same@example.com")
    expect(await sqlState(addUser(projectA, "same@example.com"))).toBe("23505")
  })

  it("refuses rows that point at another project's user, session, client or token", async () => {
    const userOfA = await addUser(projectA, "owner-a@example.com")
    const sessionOfA = await addSession(projectA, userOfA)
    await addClient(projectA, "app_shared_name")

    // A session in project B for project A's user.
    expect(await sqlState(addSession(projectB, userOfA))).toBe("23503")
    // An account in project B for project A's user.
    expect(
      await sqlState(
        client.query(
          `insert into identity.account (id, project_id, user_id, provider_id, account_id)
           values ($1, $2, $3, 'credential', $3)`,
          [newId(), projectB, userOfA],
        ),
      ),
    ).toBe("23503")
    // A refresh token in project B for project A's client, user and session.
    const userOfB = await addUser(projectB, "owner-b@example.com")
    const refresh = (clientId: string, userId: string, sessionId: string | null) =>
      client.query(
        `insert into identity.oauth_refresh_token (id, project_id, token, client_id, session_id, user_id, scopes, expires_at)
         values ($1, $2, $3, $4, $5, $6, array['openid'], now() + interval '30 days')`,
        [newId(), projectB, newId(), clientId, sessionId, userId],
      )
    expect(await sqlState(refresh("app_shared_name", userOfB, null))).toBe("23503")
    await addClient(projectB, "app_shared_name")
    expect(await sqlState(refresh("app_shared_name", userOfA, null))).toBe("23503")
    expect(await sqlState(refresh("app_shared_name", userOfB, sessionOfA))).toBe("23503")
    expect(await sqlState(refresh("app_shared_name", userOfB, null))).toBeUndefined()
  })

  it("keeps tokens when their session ends and removes everything with the user", async () => {
    const userId = await addUser(projectA, "tokens@example.com")
    const sessionId = await addSession(projectA, userId)
    await addClient(projectA, "app_tokens")
    const refreshId = newId()
    await client.query(
      `insert into identity.oauth_refresh_token (id, project_id, token, client_id, session_id, user_id, scopes, expires_at)
       values ($1, $2, $3, 'app_tokens', $4, $5, array['openid', 'offline_access'], now() + interval '30 days')`,
      [refreshId, projectA, newId(), sessionId, userId],
    )

    await client.query("delete from identity.session where project_id = $1 and id = $2", [
      projectA,
      sessionId,
    ])
    const kept = await client.query(
      "select project_id, session_id from identity.oauth_refresh_token where id = $1",
      [refreshId],
    )
    expect(kept.rows).toEqual([{ project_id: projectA, session_id: null }])

    await client.query(`delete from identity."user" where project_id = $1 and id = $2`, [projectA, userId])
    const gone = await client.query("select 1 from identity.oauth_refresh_token where id = $1", [refreshId])
    expect(gone.rowCount).toBe(0)
  })

  it("removes a project's identity rows when the project is deleted, and only that project's", async () => {
    await addUser(projectB, "stays@example.com")
    const count = async (projectId: string) =>
      (
        await client.query<{ n: number }>(
          `select count(*)::int as n from identity."user" where project_id = $1`,
          [projectId],
        )
      ).rows[0]?.n
    expect(await count(projectA)).toBeGreaterThan(0)

    await client.query("delete from console.project where id = $1", [projectA])
    expect(await count(projectA)).toBe(0)
    expect(await count(projectB)).toBeGreaterThan(0)
  })

  it("does not let a team with projects be deleted", async () => {
    // 23001: restrict_violation (ON DELETE RESTRICT).
    expect(await sqlState(client.query("delete from console.organization"))).toBe("23001")
  })
})
