/**
 * Apple Push Notification service: notifications for the iOS app, whose WebView has no Web Push.
 * The app saves its device token as the endpoint "apns:<token>" in push_subscriptions (src/lib/push.ts).
 *
 * Needs, from Apple Developer > Keys (a key with "Apple Push Notifications service" enabled):
 *   APNS_KEY      the .p8 file's contents (BEGIN/END lines included; "\n" escapes are fine)
 *   APNS_KEY_ID   the key's 10-character ID
 *   APNS_TEAM_ID  the team ID (defaults to the app's signing team)
 *   APNS_TOPIC    the bundle ID (defaults to com.hooperally.app)
 * Without APNS_KEY / APNS_KEY_ID, iOS pushes are skipped.
 * Also updates the app's Live Activities (sendLiveActivity: 球局倒數, api/_lib/liveActivity.ts).
 */
import { createPrivateKey, sign, type KeyObject } from 'node:crypto'
import { connect, type ClientHttp2Session } from 'node:http2'

const PRODUCTION = 'https://api.push.apple.com'
/** Builds run from Xcode get development tokens, which only the sandbox accepts; TestFlight / App Store get production ones. */
const SANDBOX = 'https://api.sandbox.push.apple.com'

let key: KeyObject | null | undefined
function signingKey(): KeyObject | null {
  if (key !== undefined) return key
  const pem = process.env.APNS_KEY?.replace(/\\n/g, '\n').trim()
  try {
    key = pem && process.env.APNS_KEY_ID ? createPrivateKey(pem) : null
  } catch (e) {
    console.error('APNS_KEY is not a valid .p8 key', e)
    key = null
  }
  return key
}

export const apnsReady = () => signingKey() !== null

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')

/** Apple wants a new token at most every 20 minutes and refuses ones older than an hour. */
let jwt: { token: string; at: number } | null = null
function providerToken(): string {
  if (jwt && Date.now() - jwt.at < 40 * 60_000) return jwt.token
  const header = b64url(JSON.stringify({ alg: 'ES256', kid: process.env.APNS_KEY_ID }))
  const claims = b64url(JSON.stringify({ iss: process.env.APNS_TEAM_ID || '357M7R5652', iat: Math.floor(Date.now() / 1000) }))
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), { key: signingKey()!, dsaEncoding: 'ieee-p1363' })
  jwt = { token: `${header}.${claims}.${b64url(signature)}`, at: Date.now() }
  return jwt.token
}

export interface ApnsMessage {
  title: string
  body: string
  url: string
  tag?: string
  /** keep each one, stacked by tag, instead of replacing the last (see PushPayload) */
  stack?: boolean
  account?: string
}

/** 'sent', 'gone' (token no longer valid) or 'failed <status> <reason>'. */
export type ApnsResult = string

const TOPIC = () => process.env.APNS_TOPIC || 'com.hooperally.app'

interface Kind {
  /** 'alert' for a notification, 'liveactivity' for a Live Activity update */
  type: 'alert' | 'liveactivity'
  /** Notifications with the same tag replace each other. */
  tag?: string
}

function post(session: ClientHttp2Session, token: string, body: string, kind: Kind): Promise<{ status: number; reason?: string }> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {
      ':method': 'POST',
      ':path': `/3/device/${token}`,
      authorization: `bearer ${providerToken()}`,
      'apns-topic': kind.type === 'liveactivity' ? `${TOPIC()}.push-type.liveactivity` : TOPIC(),
      'apns-push-type': kind.type,
      'apns-priority': '10',
      // A message older than a day isn't worth a notification (as with Web Push).
      'apns-expiration': String(Math.floor(Date.now() / 1000) + 60 * 60 * 24),
    }
    // At most 64 bytes.
    if (kind.tag) headers['apns-collapse-id'] = kind.tag.slice(0, 64)
    const req = session.request(headers)
    let status = 0
    let data = ''
    req.setTimeout(5000, () => req.close())
    req.on('response', (h) => (status = Number(h[':status'])))
    req.setEncoding('utf8')
    req.on('data', (c: string) => (data += c))
    req.on('end', () => {
      let reason: string | undefined
      try {
        reason = data ? (JSON.parse(data) as { reason?: string }).reason : undefined
      } catch {
        /* no body */
      }
      resolve({ status, reason })
    })
    req.on('error', reject)
    req.end(body)
  })
}

async function sendVia(origin: string, tokens: string[], body: string, kind: Kind) {
  const session = connect(origin)
  session.on('error', () => {})
  try {
    return await Promise.all(tokens.map((t) => post(session, t, body, kind).catch((e: Error) => ({ status: 0, reason: e.message }))))
  } finally {
    session.close()
  }
}

/** Send one message to several device tokens. Never throws. */
export async function sendApns(tokens: string[], m: ApnsMessage): Promise<Map<string, ApnsResult>> {
  const body = JSON.stringify({
    aps: { alert: { title: m.title, body: m.body }, sound: 'default', ...(m.tag ? { 'thread-id': m.tag } : {}) },
    url: m.url,
    account: m.account,
  })
  // stacked ones share only the thread-id (one stack per chat); the rest also collapse, a new one replacing the last
  return sendAll(tokens, body, { type: 'alert', tag: m.stack ? undefined : m.tag })
}

/**
 * Update (or end) Live Activities by their push tokens. `aps` is the payload's aps without the timestamp:
 * { event: 'update' | 'end', 'content-state': {...}, 'dismissal-date'?, 'stale-date'? }. Never throws.
 */
export async function sendLiveActivity(tokens: string[], aps: Record<string, unknown>): Promise<Map<string, ApnsResult>> {
  const body = JSON.stringify({ aps: { timestamp: Math.floor(Date.now() / 1000), ...aps } })
  return sendAll(tokens, body, { type: 'liveactivity' })
}

async function sendAll(tokens: string[], body: string, kind: Kind): Promise<Map<string, ApnsResult>> {
  const out = new Map<string, ApnsResult>()
  if (!tokens.length || !apnsReady()) return out
  try {
    const first = await sendVia(PRODUCTION, tokens, body, kind)
    // A development token: production says BadDeviceToken, so try the sandbox with those.
    const retry = tokens.filter((_, i) => first[i].status === 400 && first[i].reason === 'BadDeviceToken')
    const second = retry.length ? await sendVia(SANDBOX, retry, body, kind) : []
    const results = new Map<string, { status: number; reason?: string }>()
    tokens.forEach((t, i) => results.set(t, first[i]))
    retry.forEach((t, i) => results.set(t, second[i]))
    for (const [t, r] of results) {
      if (r.status === 200) out.set(t, 'sent')
      // 410: the app was removed or notifications turned off. BadDeviceToken on both servers: never valid.
      else if (r.status === 410 || r.reason === 'BadDeviceToken' || r.reason === 'Unregistered') out.set(t, 'gone')
      else {
        console.error(`apns ${kind.type} push failed`, r.status, r.reason, `key ${process.env.APNS_KEY_ID?.length ?? 0} chars, team ${process.env.APNS_TEAM_ID || '357M7R5652'}`)
        out.set(t, `failed ${r.status} ${r.reason ?? ''}`.trim())
      }
    }
  } catch (e) {
    console.error('apns push failed', e)
  }
  return out
}
