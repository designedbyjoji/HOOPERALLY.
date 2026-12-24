/**
 * Photos players upload (profile photos, 實戰球鞋櫃 shoes, 球員卡收藏 card pictures, 賽事刊登 主視覺) live in Vercel Blob, not in the database:
 * the database keeps only the photo's URL. The app still sends a data URL (already shrunk on the
 * device); the server checks it, stores it here, and saves the URL.
 *
 * The store is public: anyone with a photo's URL can see it, the URL is long and random, and
 * nothing lists them. Web and mobile apps can show it like any picture, without a session.
 * Needs BLOB_READ_WRITE_TOKEN (set by connecting the Blob store to the Vercel project).
 */
import { del, put } from '@vercel/blob'

const DATA_URL = /^data:(image\/(jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/

/** A photo in our Blob store (as opposed to a LINE / Google profile photo or an old data URL). */
export function isStoredPhoto(url: unknown): url is string {
  return typeof url === 'string' && /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\//i.test(url)
}

/** Store a checked data URL in Blob under folder/ (e.g. "avatars"). Resolves to its public URL. */
export async function storePhoto(dataUrl: string, folder: 'avatars' | 'shoes' | 'cards' | 'events'): Promise<string> {
  const m = DATA_URL.exec(dataUrl)
  if (!m) throw new Error('not an image data URL')
  const [, contentType, ext] = m
  const blob = await put(`${folder}/${ext === 'jpeg' ? 'photo.jpg' : 'photo.' + ext}`, Buffer.from(m[3], 'base64'), {
    access: 'public',
    contentType,
    // every upload gets its own URL, so it can be cached for good
    addRandomSuffix: true,
    cacheControlMaxAge: 31_536_000,
  })
  return blob.url
}

/** Delete a photo that was replaced or removed. Never throws: a leftover file only costs a little storage. */
export async function removePhoto(url: unknown): Promise<void> {
  if (!isStoredPhoto(url)) return
  try {
    await del(url)
  } catch (e) {
    console.error('removePhoto failed', e)
  }
}
