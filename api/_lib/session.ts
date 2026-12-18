/**
 * Server-side session: a signed JWT in an HttpOnly cookie.
 * Files under api/_lib are not deployed as endpoints (Vercel skips paths starting with _).
 */
import { SignJWT, jwtVerify } from 'jose'

export const SESSION_COOKIE = 'hooperally_session'
const MAX_AGE = 60 * 60 * 24 * 30 // 30 days

/** A login identity after the provider's token has been verified. */
export interface VerifiedIdentity {
  provider: 'google' | 'line'
  subject: string
  name: string
  email?: string
  picture?: string
}

let devSecret: Uint8Array | null = null

function secret(): Uint8Array {
  const s = process.env.AUTH_SECRET
  if (s && s.length >= 32) return new TextEncoder().encode(s)
  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    // Local dev without AUTH_SECRET: a random key per server start (sessions reset on restart).
    devSecret ??= crypto.getRandomValues(new Uint8Array(32))
    return devSecret
  }
  throw new Error('AUTH_SECRET is missing or shorter than 32 characters')
}

/** Session token for a user id in the users table. */
export async function createSession(userId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret())
}

/** The signed-in user's id, or null. */
export async function readSession(request: Request): Promise<string | null> {
  const token = getCookie(request, SESSION_COOKIE)
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] })
    // Sessions from before the database (no user id) are treated as signed out.
    return typeof payload.sub === 'string' && payload.sub.startsWith('u-') ? payload.sub : null
  } catch {
    return null
  }
}

export function sessionCookie(request: Request, value: string, maxAge = MAX_AGE): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
}

function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie') ?? ''
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return v.join('=')
  }
  return null
}

export function json(body: unknown, init: ResponseInit = {}): Response {
  // a Headers object (e.g. two set-cookie lines) survives this; spreading one into {} would not
  const headers = new Headers(init.headers)
  if (!headers.has('content-type')) headers.set('content-type', 'application/json; charset=utf-8')
  if (!headers.has('cache-control')) headers.set('cache-control', 'no-store')
  return new Response(JSON.stringify(body), { ...init, headers })
}
