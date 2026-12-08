/**
 * Thin wrappers over node:crypto and jose. No cryptography is implemented here: every function only
 * calls a standard primitive with fixed, reviewed parameters (docs/SECURITY.md §3.4).
 */
import {
  createHash,
  createSecretKey,
  hkdfSync,
  randomBytes,
  randomUUIDv7,
  timingSafeEqual,
} from "node:crypto"
import { CompactEncrypt, compactDecrypt, decodeProtectedHeader } from "jose"

/**
 * A new ID for database rows: UUIDv7 (RFC 9562), ordered by creation time to the millisecond (IDs made in
 * the same millisecond are in random order). IDs are not secrets.
 */
export function newId(): string {
  return randomUUIDv7()
}

/** A random token of `bytes` bytes (default 256 bits), base64url. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url")
}

/** SHA-256 of a high-entropy token (API keys, session handles). Not for passwords: use Argon2id. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("base64url")
}

/** Constant-time comparison of two strings. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8")
  const right = Buffer.from(b, "utf8")
  return left.length === right.length && timingSafeEqual(left, right)
}

/**
 * Derives a 256-bit sub-key from the master secret with HKDF-SHA-256 (RFC 5869).
 * `context` separates uses (for example `better-auth-secret:v1`), `salt` separates owners (a project ID).
 */
export function deriveSecret(masterSecret: string, salt: string, context: string): string {
  const key = hkdfSync("sha256", Buffer.from(masterSecret, "utf8"), salt, context, 32)
  return Buffer.from(key).toString("base64url")
}

export interface SecretBox {
  /** The newest key's ID, which `encrypt` names in every JWE header (stored to find rows to re-encrypt). */
  readonly keyId: string
  /** Encrypts with the newest key: compact JWE, `dir` + `A256GCM`, with the key ID in the header. */
  encrypt(plaintext: string): Promise<string>
  /** Decrypts with the key named in the JWE header; fails for unknown keys or tampered values. */
  decrypt(jwe: string): Promise<string>
}

/**
 * Encryption of stored secrets (developers' social-login client secrets).
 * `keys` is "kid:base64url-32-bytes" entries separated by commas, newest first, so old values keep
 * decrypting after a rotation while new ones use the newest key.
 */
export function createSecretBox(keys: string): SecretBox {
  const entries = keys
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const separator = entry.indexOf(":")
      const kid = entry.slice(0, separator)
      const raw = Buffer.from(entry.slice(separator + 1), "base64url")
      if (separator < 1 || raw.length !== 32) {
        throw new Error("Each encryption key must be 'kid:' followed by 32 bytes in base64url")
      }
      return { kid, key: createSecretKey(raw) }
    })
  const newest = entries[0]
  if (!newest) throw new Error("At least one encryption key is required")
  const byKid = new Map(entries.map((entry) => [entry.kid, entry.key]))

  return {
    keyId: newest.kid,
    async encrypt(plaintext) {
      return new CompactEncrypt(new TextEncoder().encode(plaintext))
        .setProtectedHeader({ alg: "dir", enc: "A256GCM", kid: newest.kid })
        .encrypt(newest.key)
    },
    async decrypt(jwe) {
      const { kid, alg, enc } = decodeProtectedHeader(jwe)
      const key = typeof kid === "string" ? byKid.get(kid) : undefined
      if (!key || alg !== "dir" || enc !== "A256GCM") throw new Error("Unknown encryption key")
      const { plaintext } = await compactDecrypt(jwe, key, {
        keyManagementAlgorithms: ["dir"],
        contentEncryptionAlgorithms: ["A256GCM"],
      })
      return new TextDecoder().decode(plaintext)
    },
  }
}

export interface ApiKey {
  /** The full key, shown to the developer once. */
  key: string
  /** Stored and shown: `ez_sk_` and the first 8 characters of the random part. */
  prefix: string
  lastFour: string
  /** Stored instead of the key. */
  hash: string
}

/** A Management API secret key: `ez_sk_` + 256 random bits. */
export function createApiKey(): ApiKey {
  const key = `ez_sk_${randomToken(32)}`
  return { key, prefix: key.slice(0, 14), lastFour: key.slice(-4), hash: hashToken(key) }
}
