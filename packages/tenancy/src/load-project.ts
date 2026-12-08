import { consoleTables, type IdentityDatabase } from "@ezauth/db"
import { and, eq, isNull } from "drizzle-orm"
import type { TenantProject } from "./project-auth.ts"
import { parseBrand, parseMethods } from "./settings.ts"

/** The shape of a project reference (`console.project_ref_check`). */
export const PROJECT_REF = /^p_[a-z0-9]{8,32}$/

const { project, projectSettings } = consoleTables

/**
 * Loads what the tenant runtime and the hosted pages need about a project: one indexed query, live (not
 * deleted) projects only. Stored settings are checked again on the way in (`parseMethods`, `parseBrand`).
 */
export function projectLoader(db: IdentityDatabase) {
  return async (ref: string): Promise<TenantProject | null> => {
    if (!PROJECT_REF.test(ref)) return null
    const [row] = await db
      .select({
        id: project.id,
        ref: project.ref,
        name: project.name,
        configVersion: project.configVersion,
        environment: project.environment,
        methods: projectSettings.methods,
        brand: projectSettings.brand,
        sessionTtl: projectSettings.sessionTtl,
        refreshTtl: projectSettings.refreshTtl,
      })
      .from(project)
      .innerJoin(projectSettings, eq(projectSettings.projectId, project.id))
      .where(and(eq(project.ref, ref), isNull(project.deletedAt)))
      .limit(1)
    if (!row) return null
    return {
      id: row.id,
      ref: row.ref,
      name: row.name,
      configVersion: row.configVersion,
      environment: row.environment === "production" ? "production" : "development",
      methods: parseMethods(row.methods),
      brand: parseBrand(row.brand),
      sessionTtl: row.sessionTtl,
      refreshTtl: row.refreshTtl,
    }
  }
}
