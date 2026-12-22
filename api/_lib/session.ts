/**
 * Server-side session: a signed JWT in an HttpOnly cookie.
 * Files under api/_lib are not deployed as endpoints (Vercel skips paths starting with _).
 */
import { SignJWT, jwtVerify } from 'jose'

export const SESSION_COOKIE = 'hooperally_session'
const MAX_AGE = 60 * 60 * 24 * 30 // 30 days

/** A login identity after the provider's token has been verified. */
export interface VerifiedIdentity {
  provider: 'google' | 'line' | 'apple'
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

/** The user id a session token belongs to, or null when it is forged, expired or from before the database. */
async function verifyToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] })
    // Sessions from before the database (no user id) are treated as signed out.
    return typeof payload.sub === 'string' && payload.sub.startsWith('u-') ? payload.sub : null
  } catch {
    return null
  }
}

/*
 * 多帳號: the session cookie remembers every account signed in on this device, so the player can
 * switch between them (long press on the avatar in the menu) without signing in again.
 * Its value is the session tokens joined by "~", the active account's first:
 *   "<active>"                 one account (what every older cookie looks like)
 *   "<active>~<other>~<other>" several accounts
 *   "~<other>~<other>"         signed out, but the others are still remembered (adding an account)
 * Each token is a signed JWT, so a token in the cookie is proof of having signed in as that account.
 */

/** At most this many accounts per device; the oldest drops off. */
const MAX_ACCOUNTS = 8

export interface SavedAccount {
  userId: string
  token: string
}

/** The signed-in user's id, or null. */
export async function readSession(request: Request): Promise<string | null> {
  const first = (getCookie(request, SESSION_COOKIE) ?? '').split('~')[0]
  return first ? verifyToken(first) : null
}

/** Every account remembered on this device (the active one first, if any) and which one is active. */
export async function readDevice(request: Request): Promise<{ active: string | null; accounts: SavedAccount[] }> {
  const parts = (getCookie(request, SESSION_COOKIE) ?? '').split('~')
  const ids = await Promise.all(parts.map((t) => (t ? verifyToken(t) : null)))
  const accounts: SavedAccount[] = []
  parts.forEach((token, i) => {
    const userId = ids[i]
    if (userId && !accounts.some((a) => a.userId === userId)) accounts.push({ userId, token })
  })
  return { active: ids[0] ?? null, accounts }
}

/**
 * The Set-Cookie value for this device: `active` (one of `accounts`, or null for signed out) plus
 * the rest of `accounts`, still remembered. No accounts at all clears the cookie.
 */
export function deviceCookie(request: Request, active: string | null, accounts: SavedAccount[]): string {
  const on = accounts.find((a) => a.userId === active)
  const others = accounts.filter((a) => a !== on).slice(0, MAX_ACCOUNTS - (on ? 1 : 0))
  if (!on && !others.length) return sessionCookie(request, '', 0)
  return sessionCookie(request, [on?.token ?? '', ...others.map((a) => a.token)].join('~'))
}

/** After a verified login: that account becomes the active one, and the others stay remembered. */
export async function signInCookie(request: Request, userId: string): Promise<string> {
  const { accounts } = await readDevice(request)
  const token = await createSession(userId)
  return deviceCookie(request, userId, [{ userId, token }, ...accounts.filter((a) => a.userId !== userId)])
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
  const headers = new Headers(init.headers)
  if (!headers.has('content-type')) headers.set('content-type', 'application/json; charset=utf-8')
  if (!headers.has('cache-control')) headers.set('cache-control', 'no-store')
  return new Response(JSON.stringify(body), { ...init, headers })
}
