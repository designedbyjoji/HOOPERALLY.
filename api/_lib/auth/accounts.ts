/**
 * GET /api/auth/accounts — the accounts signed in on this device (多帳號), for the account switcher.
 * Works while signed out too (the login page lists them). For each: its name and photo, plus the
 * newest message it received and sent per chat, so the app can count unread chats with the read
 * times it keeps on the device (src/lib/unread.ts; the server keeps no read receipts).
 */
import { db } from '../db.js'
import { json, readDevice } from '../session.js'

const MS = (col: string) => `(extract(epoch from ${col}) * 1000)::float8`

export async function GET(request: Request): Promise<Response> {
  const { active, accounts } = await readDevice(request)
  const ids = accounts.map((a) => a.userId)
  if (!ids.length) return json({ active: null, accounts: [] })
  try {
    const sql = db()
    const [users, incoming, sent] = await Promise.all([
      sql.query(
        `select id, handle, display_name as "displayName", avatar_url as "avatarUrl", avatar_hue as "avatarHue"
         from users where id = any($1)`,
        [ids],
      ),
      sql.query(
        `select to_id as "userId", thread_key as key, ${MS('max(created_at)')} as at
         from messages where to_id = any($1) group by to_id, thread_key`,
        [ids],
      ),
      sql.query(
        `select from_id as "userId", thread_key as key, ${MS('max(created_at)')} as at
         from messages where from_id = any($1) group by from_id, thread_key`,
        [ids],
      ),
    ])
    const byUser = (rows: Record<string, unknown>[], id: string) =>
      Object.fromEntries(rows.filter((r) => r.userId === id).map((r) => [r.key as string, Number(r.at)]))
    const list = ids
      .map((id) => users.find((u) => u.id === id))
      .filter((u) => !!u)
      .map((u) => ({
        id: u.id as string,
        handle: u.handle as string,
        displayName: u.displayName as string,
        avatarUrl: (u.avatarUrl as string | null) ?? undefined,
        avatarHue: u.avatarHue as number,
        incoming: byUser(incoming, u.id as string),
        sent: byUser(sent, u.id as string),
      }))
    return json({ active, accounts: list })
  } catch (e) {
    console.error(e)
    return json({ error: '讀取帳號失敗，請稍後再試' }, { status: 500 })
  }
}
