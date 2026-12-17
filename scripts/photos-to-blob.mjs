// Moves uploaded photos still kept in the database (data: URLs in users.avatar_url and shoes.photo)
// to Vercel Blob, leaving their URL in the database. Idempotent: photos already moved are skipped.
// Usage: npm run photos:to-blob   (reads .env.local / .env.development.local: DATABASE_URL, BLOB_READ_WRITE_TOKEN)
import { neon } from '@neondatabase/serverless'
import { put } from '@vercel/blob'

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL
if (!url || !process.env.BLOB_READ_WRITE_TOKEN) {
  console.error('DATABASE_URL and BLOB_READ_WRITE_TOKEN must be set. Run `npx vercel env pull .env.local` first.')
  process.exit(1)
}
const sql = neon(url)

async function upload(dataUrl, folder) {
  const m = /^data:(image\/(jpeg|png|webp));base64,(.+)$/.exec(dataUrl)
  if (!m) return null
  const blob = await put(`${folder}/photo.${m[2] === 'jpeg' ? 'jpg' : m[2]}`, Buffer.from(m[3], 'base64'), {
    access: 'public',
    contentType: m[1],
    addRandomSuffix: true,
    cacheControlMaxAge: 31_536_000,
  })
  return blob.url
}

let moved = 0
let skipped = 0

const users = await sql`select id, avatar_url from users where avatar_url like 'data:%'`
for (const u of users) {
  const blobUrl = await upload(u.avatar_url, 'avatars')
  if (!blobUrl) { skipped++; continue }
  // only if the photo has not changed meanwhile
  const rows = await sql`
    update users set avatar_url = ${blobUrl}, avatar_v = null
    where id = ${u.id} and avatar_url = ${u.avatar_url} returning id`
  if (rows.length) moved++
  else skipped++
}

const shoes = await sql`select id, photo from shoes where photo like 'data:%'`
for (const s of shoes) {
  const blobUrl = await upload(s.photo, 'shoes')
  if (!blobUrl) { skipped++; continue }
  const rows = await sql`update shoes set photo = ${blobUrl} where id = ${s.id} and photo = ${s.photo} returning id`
  if (rows.length) moved++
  else skipped++
}

console.log(`Profile photos found: ${users.length}, shoe photos found: ${shoes.length}. Moved: ${moved}, skipped: ${skipped}.`)
