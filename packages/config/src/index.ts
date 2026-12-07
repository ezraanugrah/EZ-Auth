import { z } from "zod"

export { z }

/** At least 32 random bytes, written as base64url (43 characters or more). */
export const secretString = z.string().min(43, "must be at least 32 random bytes in base64url")

/**
 * Validates environment variables at start-up. The error lists every invalid name with the
 * reason, never the value, so secrets cannot end up in logs.
 */
export function parseEnv<Shape extends z.ZodRawShape>(
  shape: Shape,
  source: Record<string, string | undefined> = process.env,
): z.infer<z.ZodObject<Shape>> {
  const result = z.object(shape).safeParse(source)
  if (!result.success) {
    const lines = result.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`)
    throw new Error(`Invalid environment:\n${lines.join("\n")}`)
  }
  return result.data
}
