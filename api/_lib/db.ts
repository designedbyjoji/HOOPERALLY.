import { neon } from '@neondatabase/serverless'
import type { NeonQueryFunction } from '@neondatabase/serverless'

let client: NeonQueryFunction<false, false> | null = null

/** Neon over HTTP: one request per query (or per transaction), no connection to keep open. */
export function db(): NeonQueryFunction<false, false> {
  if (!client) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL
    if (!url) throw new Error('DATABASE_URL is not set')
    client = neon(url)
  }
  return client
}

/** Postgres unique-violation error code. */
export const UNIQUE_VIOLATION = '23505'

export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  const err = e as { code?: string; constraint?: string }
  return err?.code === UNIQUE_VIOLATION && (!constraint || err.constraint === constraint)
}

export const newId = (prefix: string) =>
  prefix + '-' + crypto.randomUUID().replace(/-/g, '').slice(0, 12)

export const threadKeyOf = (a: string, b: string) => [a, b].sort().join('|')
