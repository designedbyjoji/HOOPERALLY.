/**
 * Web Push: notifications on a player's phone or computer while the app is closed.
 * Browsers that turned notifications on are stored in push_subscriptions (see db/schema.sql);
 * public/sw.js shows what we send here.
 */
import * as webpush from 'web-push'
import { db } from './db.js'
import { apnsReady, sendApns } from './apns.js'

let configured: boolean | null = null

/** False when the VAPID keys are not set (e.g. local dev without them): pushes are then skipped. */
function ready(): boolean {
  if (configured !== null) return configured
  const publicKey = process.env.VITE_VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!publicKey || !privateKey) {
    configured = false
    return false
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://hooperally.vercel.app', publicKey, privateKey)
  configured = true
  return true
}

export interface PushPayload {
  title: string
  body: string
  /** Where tapping the notification goes, e.g. /#/chat/u-123. */
  url: string
  /**
   * Groups notifications (iOS thread-id): those with the same tag show as one stack. Unless `stack`, a new one
   * also replaces the last (a friend request then its 接受, a game changed twice).
   */
  tag?: string
  /** Chat messages: each one stays, stacked by their tag (one stack per chat), instead of replacing the last. */
  stack?: boolean
  /** Shown beside the text where the platform supports it. */
  icon?: string
  /** The account it is for (set by pushTo). */
  account?: string
}

/**
 * The app polls every 15 s while on screen (5 s in a chat), and markActive writes at most every 20 s;
 * allow for a slow request or two.
 */
const ACTIVE_MS = 50_000

/** Remember that the user has the app open right now. Never throws. Writes at most every 20 s, not on every poll. */
export async function markActive(userId: string): Promise<void> {
  try {
    await db()`
      update users set last_active_at = now()
      where id = ${userId} and (last_active_at is null or last_active_at < now() - interval '20 seconds')`
  } catch (e) {
    console.error('markActive failed', e)
  }
}

/** The app left the screen (sent to the background, tab hidden): push again right away instead of after ACTIVE_MS. Never throws. */
export async function markAway(userId: string): Promise<void> {
  try {
    await db()`update users set last_active_at = null where id = ${userId}`
  } catch (e) {
    console.error('markAway failed', e)
  }
}

/** True while the user has the app open on some device: they see the in-app banner instead of a push. */
async function isActive(userId: string): Promise<boolean> {
  try {
    const rows = (await db()`
      select 1 from users where id = ${userId} and last_active_at > now() - make_interval(secs => ${ACTIVE_MS / 1000})`) as unknown[]
    return rows.length > 0
  } catch (e) {
    console.error('isActive failed', e)
    return false // when unsure, notify
  }
}

/**
 * For chat messages: push only when the user is not in the app right now (the app shows its own banner,
 * components/MessageBanner.tsx). iPhones revoke push for web apps that receive pushes without showing
 * them, so this is decided here rather than by hiding the notification in the service worker.
 */
export async function pushIfAway(userId: string, payload: PushPayload): Promise<void> {
  if (await isActive(userId)) {
    console.log('push skipped: in the app', userId)
    return
  }
  await pushTo(userId, payload)
}

/** Send to every device of a user. Never throws: a failed push must not fail the action that caused it. */
/** What a push did (also logged, for checking in Vercel's logs). */
export interface PushReport {
  web: number
  apns: string[]
  skipped?: string
}

export async function pushTo(userId: string, payload: PushPayload): Promise<PushReport> {
  const report: PushReport = { web: 0, apns: [] }
  const web = ready()
  if (!web && !apnsReady()) {
    console.log('push skipped: neither VAPID nor APNs is configured')
    return { ...report, skipped: 'VAPID 與 APNs 都沒有設定' }
  }
  // 多帳號: a phone can get notifications for several accounts. Say which one this is for (tapping it
  // switches there, src/lib/store.tsx), and keep each account's notifications from replacing the other's.
  payload = { ...payload, account: userId, tag: payload.tag && `${payload.tag}:${userId}` }
  try {
    const sql = db()
    const subs = (await sql`select endpoint, p256dh, auth from push_subscriptions where user_id = ${userId}`) as {
      endpoint: string
      p256dh: string
      auth: string
    }[]
    // The iOS app's device tokens (saved as "apns:<token>", see api/_lib/apns.ts).
    const apnsTokens = subs.filter((s) => s.endpoint.startsWith('apns:')).map((s) => s.endpoint.slice(5))
    const sendNative = async () => {
      if (apnsTokens.length && !apnsReady()) {
        console.log('push skipped: APNS_KEY / APNS_KEY_ID not set or not a valid .p8 key')
        report.skipped = 'APNS_KEY / APNS_KEY_ID 沒設定，或不是有效的 .p8 金鑰'
      }
      const results = await sendApns(apnsTokens, payload)
      // One line per push, for checking in Vercel's logs that it went out.
      report.web = subs.length - apnsTokens.length
      report.apns = [...results.values()]
      console.log('push', userId, `web ${report.web}`, `apns ${report.apns.join(',') || apnsTokens.length}`)
      for (const [token, r] of results) if (r === 'gone') await sql`delete from push_subscriptions where endpoint = ${'apns:' + token}`
    }
    const body = JSON.stringify(payload)
    await Promise.all([
      sendNative(),
      ...subs
        .filter((s) => web && !s.endpoint.startsWith('apns:'))
        .map(async (s) => {
          try {
            await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
              TTL: 60 * 60 * 24, // a message older than a day isn't worth a notification
              urgency: 'high',
              timeout: 5000,
            })
          } catch (e) {
            const status = (e as { statusCode?: number }).statusCode
            // 404 / 410: the browser dropped this subscription (permission revoked, app removed…).
            if (status === 404 || status === 410) await sql`delete from push_subscriptions where endpoint = ${s.endpoint}`
            else console.error('push failed', status, (e as Error).message)
          }
        }),
    ])
  } catch (e) {
    console.error('push failed', e)
  }
  return report
}

/** Push to the players of a game (球局已取消, 球局有異動). Awaited by the callers; never throws (pushTo doesn't). */
export async function notifyPlayers(userIds: string[], payload: PushPayload): Promise<void> {
  await Promise.all(userIds.map((u) => pushTo(u, payload)))
}
