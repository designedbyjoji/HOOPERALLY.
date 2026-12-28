/**
 * Upstash QStash: messages it sends back to /api/action at a set time. Used by 球局倒數 (liveActivity.ts):
 * the phone draws the countdown again only when told to, so at an hour before the start, at the start and
 * at the end QStash calls back and the server pushes the countdown, which then shows the time running,
 * 進行中, or the W / L buttons, even when the app isn't open.
 * Env: QSTASH_TOKEN, QSTASH_CURRENT_SIGNING_KEY, QSTASH_NEXT_SIGNING_KEY (Upstash console › QStash);
 * QSTASH_URL when the account is in a region other than the default. Without QSTASH_TOKEN nothing is sent.
 */
import { createHash } from 'node:crypto'
import { jwtVerify } from 'jose'

/** Where QStash calls back. Fixed: hooperally.vercel.app redirects here, and a redirect drops the POST. */
const CALLBACK = 'https://hooperally.com/api/action'

/**
 * Call back with `body` at each of `times` (epoch seconds) still to come. `key` names the message, so
 * asking again for the same time (another phone, the same game edited back) sends it once. Never throws.
 */
export async function scheduleCallbacks(key: string, body: Record<string, unknown>, times: number[]): Promise<void> {
  const token = process.env.QSTASH_TOKEN
  if (!token) return
  const base = (process.env.QSTASH_URL ?? 'https://qstash.upstash.io').replace(/\/$/, '')
  const now = Date.now() / 1000
  await Promise.all(
    times
      .filter((t) => t > now + 5)
      .map(async (t) => {
        try {
          const res = await fetch(`${base}/v2/publish/${CALLBACK}`, {
            method: 'POST',
            headers: {
              authorization: `Bearer ${token}`,
              'content-type': 'application/json',
              'upstash-not-before': String(Math.floor(t)),
              'upstash-deduplication-id': `${key}-${Math.floor(t)}`,
              'upstash-retries': '2',
            },
            body: JSON.stringify(body),
          })
          if (!res.ok) console.error('qstash publish failed', res.status, await res.text())
        } catch (e) {
          console.error('qstash publish failed', e)
        }
      }),
  )
}

/**
 * Whether a request is QStash calling back: its Upstash-Signature, a JWT signed with the current or the
 * next signing key, names /api/action and carries the body's SHA-256.
 */
export async function fromQStash(request: Request, body: string): Promise<boolean> {
  const signature = request.headers.get('upstash-signature')
  if (!signature) return false
  const keys = [process.env.QSTASH_CURRENT_SIGNING_KEY, process.env.QSTASH_NEXT_SIGNING_KEY].filter((k): k is string => !!k)
  const hash = createHash('sha256').update(body).digest('base64url')
  for (const key of keys) {
    try {
      const { payload } = await jwtVerify(signature, new TextEncoder().encode(key), { issuer: 'Upstash', algorithms: ['HS256'] })
      const sub = typeof payload.sub === 'string' ? new URL(payload.sub) : null
      if (sub?.pathname === '/api/action' && String(payload.body ?? '').replace(/=+$/, '') === hash) return true
    } catch {
      // the other key
    }
  }
  return false
}
