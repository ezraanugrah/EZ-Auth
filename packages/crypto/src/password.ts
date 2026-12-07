/**
 * Password hashing with Argon2id through `@node-rs/argon2` (docs/SECURITY.md §3.1). Nothing is implemented
 * here: these functions pass fixed, reviewed parameters to the library.
 *
 * Parameters: OWASP Password Storage Cheat Sheet minimum for Argon2id (19 MiB memory, 2 iterations,
 * 1 lane). The encoded hash records them, so raising them later still verifies old hashes.
 */
import { hash, verify } from "@node-rs/argon2"

/** `Algorithm.Argon2id` in @node-rs/argon2 (a const enum, so written as its value). */
const ARGON2ID = 2

export const ARGON2ID_PARAMETERS = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const

/** An encoded Argon2id hash (`$argon2id$v=19$m=19456,t=2,p=1$…`). */
export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2ID_PARAMETERS)
}

/** True when `password` matches `encoded`. Malformed hashes count as no match. */
export async function verifyPassword(encoded: string, password: string): Promise<boolean> {
  try {
    return await verify(encoded, password)
  } catch {
    return false
  }
}
