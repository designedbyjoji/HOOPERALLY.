import { db, isUniqueViolation, newId } from './db.js'
import type { VerifiedIdentity } from './session.js'

function handleBase(identity: VerifiedIdentity): string {
  const clean = (identity.email?.split('@')[0] ?? '').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 14)
  return clean.length >= 3 ? clean : 'hooper' + (clean ? '_' + clean : '')
}

/**
 * Find or create the account for a verified login. Returns the user id.
 * Returning users keep their own name, handle and uploaded photo; otherwise photo and email follow the provider.
 */
export async function upsertUser(identity: VerifiedIdentity): Promise<string> {
  const sql = db()
  const base = handleBase(identity)
  for (let attempt = 0; attempt < 5; attempt++) {
    const handle = attempt === 0 ? base : `${base}_${Math.floor(Math.random() * 9000 + 1000)}`
    try {
      const rows = await sql`
        insert into users (id, provider, provider_id, handle, display_name, email, avatar_url, avatar_hue)
        values (${newId('u')}, ${identity.provider}, ${identity.subject}, ${handle},
                ${identity.name.slice(0, 20)}, ${identity.email ?? null}, ${identity.picture ?? null},
                ${Math.floor(Math.random() * 360)})
        on conflict (provider, provider_id) do update set
          -- a photo the player uploaded (in Blob storage, or an older data: URL) wins over the provider's
          avatar_url = case when users.avatar_url like 'data:%'
                              or users.avatar_url like 'https://%.public.blob.vercel-storage.com/%' then users.avatar_url
                            else coalesce(excluded.avatar_url, users.avatar_url) end,
          email      = coalesce(excluded.email, users.email)
        returning id`
      return rows[0].id as string
    } catch (e) {
      if (!isUniqueViolation(e, 'users_handle_lower')) throw e
    }
  }
  throw new Error('Could not pick a unique handle')
}
