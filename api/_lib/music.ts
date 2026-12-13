/**
 * Turn a pasted playlist / album link into what a 球局歌單 card needs, with no API keys:
 * the link says which service, kind and id; the service's public oEmbed or the page's
 * meta tags give the title and cover.
 *
 * Spotify        open.spotify.com/playlist/{id}, /album/{id} (also /intl-xx/…), spotify:playlist:{id},
 *                spotify.link short links                                    → Spotify oEmbed
 * Apple Music    music.apple.com/{cc}/playlist/{slug}/pl.{id}, /album/{slug}/{id} → page meta tags
 * YouTube Music  music.youtube.com/playlist?list={id} (albums are shared this way too),
 *                music.youtube.com/browse/MPREb_… (album page)               → YouTube oEmbed / page meta tags
 *                www.youtube.com/playlist?list=…, watch?…&list=…, youtu.be/…?list=… are accepted as well
 */

export type MusicService = 'spotify' | 'apple' | 'youtube'
export type MusicKind = 'playlist' | 'album'

export interface MusicItem {
  service: MusicService
  kind: MusicKind
  /** Stable id within the service, used to spot duplicates. */
  id: string
  /** Clean link to open it with. */
  url: string
  title: string
  cover?: string
}

export class MusicLinkError extends Error {}

const TIMEOUT_MS = 6000
const UA = 'Mozilla/5.0 (compatible; HOOPERALLY/1.0)'
const NOT_FOUND = '找不到這個歌單，請確認連結正確且歌單是公開的'
const OFFLINE = '暫時無法連線，請稍後再試'

type Ref = Omit<MusicItem, 'title' | 'cover'>

/* ---------------- parsing ---------------- */

const SPOTIFY_ID = '[A-Za-z0-9]{22}'
const SPOTIFY_PATH = new RegExp(`^/(?:intl-[a-z-]+/)?(playlist|album)/(${SPOTIFY_ID})(?:/|$)`)
const SPOTIFY_URI = new RegExp(`^spotify:(playlist|album):(${SPOTIFY_ID})$`)
const SPOTIFY_IN_PAGE = new RegExp(`https://open\\.spotify\\.com/(?:intl-[a-z-]+/)?(playlist|album)/(${SPOTIFY_ID})`)

const spotifyRef = (kind: MusicKind, id: string): Ref => ({
  service: 'spotify', kind, id, url: `https://open.spotify.com/${kind}/${id}`,
})

function fromSpotifyUrl(url: URL): Ref | null {
  if (url.hostname !== 'open.spotify.com') return null
  const m = url.pathname.match(SPOTIFY_PATH)
  return m ? spotifyRef(m[1] as MusicKind, m[2]) : null
}

// /tw/playlist/name/pl.xxxx · /tw/playlist/pl.u-xxxx · /tw/album/name/123 · /tw/album/123
const APPLE_PATH = /^\/([a-z]{2})\/(playlist|album)\/(?:[^/]+\/)?(pl\.[A-Za-z0-9-]+|\d+)\/?$/

function fromAppleUrl(url: URL): Ref | null {
  const m = url.pathname.match(APPLE_PATH)
  if (!m) return null
  const [, , kind, id] = m
  if ((kind === 'playlist') !== id.startsWith('pl.')) return null
  return { service: 'apple', kind: kind as MusicKind, id, url: `https://music.apple.com${url.pathname.replace(/\/$/, '')}` }
}

const YT_LIST = /^[A-Za-z0-9_-]{10,80}$/
const YT_BROWSE = /^\/browse\/(MPREb_[A-Za-z0-9_-]+)$/

function fromYouTubeUrl(url: URL): Ref | null {
  const music = url.hostname === 'music.youtube.com'
  const album = music && url.pathname.match(YT_BROWSE)
  if (album) return { service: 'youtube', kind: 'album', id: album[1], url: `https://music.youtube.com/browse/${album[1]}` }
  const list = url.searchParams.get('list')
  if (!list || !YT_LIST.test(list)) return null
  // Albums on YouTube Music are shared as playlists whose id starts with OLAK5uy_.
  const kind: MusicKind = list.startsWith('OLAK5uy_') ? 'album' : 'playlist'
  return {
    service: 'youtube', kind, id: list,
    url: music ? `https://music.youtube.com/playlist?list=${list}` : `https://www.youtube.com/playlist?list=${list}`,
  }
}

const YT_HOSTS = ['music.youtube.com', 'www.youtube.com', 'youtube.com', 'm.youtube.com', 'youtu.be']
const SPOTIFY_SHORT = ['spotify.link', 'spotify.app.link']

async function parse(raw: string): Promise<Ref> {
  const text = raw.trim()
  const uri = text.match(SPOTIFY_URI)
  if (uri) return spotifyRef(uri[1] as MusicKind, uri[2])

  // Share sheets sometimes add words before the link ("Listen to … https://…").
  const found = text.match(/https?:\/\/\S+/i)?.[0] ?? text
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(found) ? found : `https://${found}`)
  } catch {
    throw new MusicLinkError('這不是有效的網址')
  }
  const host = url.hostname.toLowerCase()

  if (host === 'open.spotify.com') {
    const ref = fromSpotifyUrl(url)
    if (ref) return ref
    throw new MusicLinkError('目前只支援歌單或專輯的連結，不支援單曲或歌手頁')
  }
  if (SPOTIFY_SHORT.includes(host)) {
    // Short links redirect, or serve a page that carries the full link.
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) })
      const landed = fromSpotifyUrl(new URL(res.url))
      if (landed) return landed
      const m = (await res.text()).match(SPOTIFY_IN_PAGE)
      if (m) return spotifyRef(m[1] as MusicKind, m[2])
    } catch {
      /* fall through */
    }
    throw new MusicLinkError('無法開啟這個短網址，請改貼 open.spotify.com 的歌單連結')
  }
  if (host === 'music.apple.com' || host === 'geo.music.apple.com') {
    if (url.searchParams.has('i')) throw new MusicLinkError('這是單曲連結，請改貼歌單或專輯的連結')
    const ref = fromAppleUrl(url)
    if (ref) return ref
    throw new MusicLinkError('目前只支援歌單或專輯的連結，不支援單曲或歌手頁')
  }
  if (YT_HOSTS.includes(host)) {
    const ref = fromYouTubeUrl(url)
    if (ref) return ref
    throw new MusicLinkError('請貼上 YouTube Music 歌單或專輯的連結（網址裡要有 list=）')
  }
  throw new MusicLinkError('請貼上 Spotify、Apple Music 或 YouTube Music 的歌單連結')
}

/* ---------------- title & cover ---------------- */

async function get(url: string): Promise<Response> {
  let res: Response
  try {
    res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'zh-TW,zh;q=0.9,en;q=0.8' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw new MusicLinkError(OFFLINE)
  }
  // Spotify answers 500 (not 404) for an id that doesn't exist or a private playlist.
  if (!res.ok) throw new MusicLinkError(NOT_FOUND)
  return res
}

async function oEmbed(endpoint: string, link: string) {
  const res = await get(`${endpoint}?format=json&url=${encodeURIComponent(link)}`)
  try {
    const data = (await res.json()) as { title?: unknown; thumbnail_url?: unknown }
    return { title: data.title, cover: data.thumbnail_url }
  } catch {
    throw new MusicLinkError(NOT_FOUND)
  }
}

const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|#39);/gi, (all, e: string) => {
    const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
    if (named[e.toLowerCase()]) return named[e.toLowerCase()]
    const code = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    return Number.isFinite(code) ? String.fromCodePoint(code) : all
  })

function meta(html: string, key: string): string | undefined {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]
    if (name !== key) continue
    const content = tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1]
    if (content) return decode(content)
  }
  return undefined
}

async function pageMeta(link: string) {
  const html = await (await get(link)).text()
  return { html, image: meta(html, 'og:image') }
}

async function describe(ref: Ref): Promise<{ title: unknown; cover: unknown }> {
  switch (ref.service) {
    case 'spotify':
      return oEmbed('https://open.spotify.com/oembed', ref.url)
    case 'youtube': {
      if (ref.id.startsWith('MPREb_')) {
        const { html, image } = await pageMeta(ref.url)
        return { title: meta(html, 'og:title'), cover: image }
      }
      const { title, cover } = await oEmbed('https://www.youtube.com/oembed', `https://www.youtube.com/playlist?list=${ref.id}`)
      // Video thumbnails are 4:3 with black bars; the bar-free medium size crops cleanly to a square.
      return { title, cover: typeof cover === 'string' ? cover.replace(/\/hqdefault\.jpg$/, '/mqdefault.jpg') : cover }
    }
    case 'apple': {
      const { html, image } = await pageMeta(ref.url)
      // apple:title is the bare name; og:title adds "… on Apple Music" in the page's language.
      const title = meta(html, 'apple:title') ?? meta(html, 'og:title')?.replace(/\s+on Apple Music$/, '')
      // og:image is a 1200×630 share card; the same image server gives a square crop.
      const cover = image && /^https:\/\/[^/]+\.mzstatic\.com\/image\/thumb\//.test(image) ? image.replace(/\/[^/]+$/, '/600x600bb.jpg') : image
      return { title, cover }
    }
  }
}

export async function resolveMusicLink(raw: string): Promise<MusicItem> {
  const ref = await parse(raw)
  const { title: t, cover: c } = await describe(ref)
  const title = typeof t === 'string' ? [...t.trim()].slice(0, 100).join('') : ''
  if (!title) throw new MusicLinkError(NOT_FOUND)
  const cover = typeof c === 'string' && /^https:\/\/[^\s"'<>]+$/.test(c) && c.length <= 500 ? c : undefined
  return { ...ref, title, cover }
}
