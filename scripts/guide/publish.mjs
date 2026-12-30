// Uploads recorded guide videos to Vercel Blob and writes their addresses to src/lib/guides.json.
// Usage: npm run guides:publish -- <folder> [id …]   (every <id>.mp4 in the folder, or only those named; macOS)
// Each upload gets its own address, so versions of the app already out keep the video they know.
import { put } from '@vercel/blob'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GUIDES } from './guides.mjs'

const [dir, ...only] = process.argv.slice(2)
if (!dir || !process.env.BLOB_READ_WRITE_TOKEN) {
  console.error('Usage: npm run guides:publish -- <folder> [id …]   (needs BLOB_READ_WRITE_TOKEN in .env.local)')
  process.exit(1)
}
const ids = readdirSync(dir).filter((f) => f.endsWith('.mp4')).map((f) => f.slice(0, -4))
  .filter((id) => id in GUIDES && (!only.length || only.includes(id)))
const missing = only.filter((id) => !ids.includes(id))
if (missing.length || !ids.length) {
  console.error('No video for: ' + (missing.join(', ') || dir))
  process.exit(1)
}

execFileSync('swift', [fileURLToPath(new URL('poster.swift', import.meta.url)), ...ids.map((id) => join(dir, id + '.mp4'))], { stdio: 'inherit' })

const upload = async (id, ext, contentType) => (await put(`guides/${id}.${ext}`, readFileSync(join(dir, `${id}.${ext}`)), {
  access: 'public', contentType, addRandomSuffix: true, cacheControlMaxAge: 31_536_000,
})).url

const out = new URL('../../src/lib/guides.json', import.meta.url)
const media = JSON.parse(readFileSync(out, 'utf8'))
for (const id of ids) {
  const [video, poster] = await Promise.all([upload(id, 'mp4', 'video/mp4'), upload(id, 'jpg', 'image/jpeg')])
  media[id] = { video, poster }
  writeFileSync(out, JSON.stringify(media, null, 2) + '\n')
  console.log(id)
}
