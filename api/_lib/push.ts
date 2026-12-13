/**
 * Web Push: notifications on a player's phone or computer while the app is closed.
 * Browsers that turned notifications on are stored in push_subscriptions (see db/schema.sql);
 * public/sw.js shows what we send here.
 */
import * as webpush from 'web-push'
import { db } from './db.js'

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
  /** Notifications with the same tag replace each other (one per chat). */
  tag?: string
  /** Shown beside the text where the platform supports it. */
  icon?: string
}

/** Send to every device of a user. Never throws: a failed push must not fail the action that caused it. */
export async function pushTo(userId: string, payload: PushPayload): Promise<void> {
  if (!ready()) return
  try {
    const sql = db()
    const subs = (await sql`select endpoint, p256dh, auth from push_subscriptions where user_id = ${userId}`) as {
      endpoint: string
      p256dh: string
      auth: string
    }[]
    const body = JSON.stringify(payload)
    await Promise.all(
      subs.map(async (s) => {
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
    )
  } catch (e) {
    console.error('push failed', e)
  }
}
