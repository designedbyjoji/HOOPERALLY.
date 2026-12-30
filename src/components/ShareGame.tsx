import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useMe, useStore, useUserSearch } from '../lib/store'
import type { Ok } from '../lib/store'
import { courtOf, friendsOf, userOf } from '../lib/selectors'
import { renderStory } from '../lib/storyImage'
import { shareToIgStory } from '../lib/igStory'
import { isNative } from '../lib/native'
import { gameUrl } from '../lib/returnTo'
import type { Game, User } from '../types'
import { Avatar, useUI } from './ui'
import { FigmaCheck, IconSearch, IconSend } from './Icons'
import { Bounce, ShareSkeleton } from './Loader'

export const IconShareOut = () => (
  <svg width={22} height={24} viewBox="0 0 22 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M11 15V2M6.5 6.5 11 2l4.5 4.5" />
    <path d="M7 10H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V11a1 1 0 0 0-1-1h-3" />
  </svg>
)

/** The share button in the 球局資訊 title bar: opens the share sheet. */
export function ShareButton({ game }: { game: Game }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="gmap-back share-btn" onClick={() => setOpen(true)} aria-label="分享球局">
        <IconSend width={26} height={26} />
      </button>
      {open && <GameShareSheet game={game} onClose={() => setOpen(false)} />}
    </>
  )
}

/** SHARE / 分享 a game: send it to friends in chat, or hand the link to another app. */
function GameShareSheet({ game, onClose }: { game: Game; onClose: () => void }) {
  const { shareGame } = useStore()
  // The story image is made as soon as the sheet opens: the phone's share menu must open straight from
  // a tap, with no waiting in between, or the browser blocks it.
  const story = useStoryFile(game)
  return (
    <ShareSheet
      onSend={(ids) => shareGame(game.id, ids)}
      emptyHint="搜尋球友的名字，或用「分享到…」把連結傳出去"
      onClose={onClose}
      out={(close) => (
        <ShareOutMenu
          heading="分享球局"
          title={game.title}
          text={`該你上場打球了！${game.title}`}
          url={gameUrl(game.id)}
          linkName="球局連結"
          story={story}
          onClose={close}
        />
      )}
    />
  )
}

/**
 * SHARE / 分享: pick friends and send them something in chat (`onSend`), or 分享到… another app (`out`,
 * given the function that closes it). Used for games and 球員卡.
 */
export function ShareSheet({ onSend, sentText = (n) => `已分享給 ${n} 位球友`, emptyHint, out, heading = '分享', sendLabel = '分享', onClose }: {
  onSend: (toIds: string[]) => Promise<Ok>
  /** the toast once sent to `n` players */
  sentText?: (n: number) => string
  emptyHint: string
  /** 分享到… another app; left out (轉傳 in chat), there is no such button */
  out?: (close: () => void) => ReactNode
  /** under SHARE: 分享, or 轉傳 */
  heading?: string
  /** the send button: 分享, or 轉傳 */
  sendLabel?: string
  onClose: () => void
}) {
  const { db } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [menu, setMenu] = useState(false)

  useEffect(() => {
    if (menu) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, menu])

  // Without a search: people you chatted with (most recent first), then your other friends.
  const suggested = useMemo(() => {
    const ids: string[] = []
    for (let i = db.messages.length - 1; i >= 0; i--) {
      const other = db.messages[i].threadKey.split('|').find((id) => id !== me.id)
      if (other && !ids.includes(other)) ids.push(other)
    }
    for (const f of friendsOf(db, me.id)) if (!ids.includes(f.id)) ids.push(f.id)
    return ids.map((id) => userOf(db, id)).filter((u): u is User => !!u && u.id !== me.id)
  }, [db, me.id])

  // With a search: any player in HOOPERALLY. (the suggested ones first). Players the app already has
  // show at once; the server's answer (every player) is added when it comes.
  const query = q.trim().toLowerCase()
  const found = useUserSearch(q)
  const shown = useMemo(() => {
    if (!query) {
      // keep anyone picked from a search visible once the search is cleared
      const extra = [...picked].filter((id) => !suggested.some((u) => u.id === id)).map((id) => userOf(db, id)).filter((u): u is User => !!u)
      return [...extra, ...suggested]
    }
    const match = (u: User) => u.displayName.toLowerCase().includes(query) || u.handle?.toLowerCase().includes(query)
    const rank = (u: User) => (suggested.some((x) => x.id === u.id) ? 0 : 1)
    const local = db.users.filter((u) => u.id !== me.id && u.profileComplete && match(u))
    const more = (found ?? []).filter((u) => !local.some((l) => l.id === u.id))
    return [...local, ...more].sort((a, b) => rank(a) - rank(b)).slice(0, 40)
  }, [query, found, suggested, picked, db, me.id])

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  // One request for everyone. Close right away; the toast reports the result.
  const send = async () => {
    if (!picked.size) return
    const n = picked.size
    onClose()
    toast(`${sendLabel}中…`)
    const r = await onSend([...picked])
    toast(r.ok ? sentText(n) : r.error)
  }

  return (
    <div className="sheet-backdrop share-backdrop" onClick={onClose}>
      <div className="share-sheet" role="dialog" aria-modal="true" aria-labelledby="share-title" onClick={(e) => e.stopPropagation()}>
        <header className="share-head">
          <button type="button" className="share-close" onClick={onClose} aria-label="關閉">
            <svg width={24} height={24} viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
              <path d="M4 4l16 16M20 4 4 20" />
            </svg>
          </button>
          <h2 id="share-title" className="gmap-title">
            <span className="wordmark">SHARE</span>
            <span className="gmap-sub">{heading}</span>
          </h2>
        </header>

        <label className="share-search">
          <input type="search" placeholder="查詢任何球友" value={q} onChange={(e) => setQ(e.target.value)} aria-label="查詢任何球友" />
          <IconSearch width={20} height={20} />
        </label>

        {shown.length === 0 && query && found === null ? (
          // still asking the server: nothing here yet isn't 找不到
          <ShareSkeleton />
        ) : shown.length === 0 ? (
          <p className="share-empty">{query ? `找不到「${q.trim()}」` : emptyHint}</p>
        ) : (
          <ul className="share-grid">
            {shown.map((u) => {
              const on = picked.has(u.id)
              return (
                <li key={u.id}>
                  <button type="button" className={'share-friend' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggle(u.id)}>
                    <span className="share-avatar">
                      <Avatar user={u} size={72} />
                      {on && <span className="share-check" aria-hidden><FigmaCheck width={15} height={12} /></span>}
                    </span>
                    <span className="share-name">{u.displayName}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        <footer className="share-foot">
          {out && (
            <button type="button" className="share-out" onClick={() => setMenu(true)}>
              <IconShareOut /> 分享到…
            </button>
          )}
          <button type="button" className="share-send" onClick={send} disabled={!picked.size}>
            <IconSend width={24} height={24} /> {picked.size > 1 ? `${sendLabel} (${picked.size})` : sendLabel}
          </button>
        </footer>
      </div>

      {menu && out?.(() => setMenu(false))}
    </div>
  )
}

/** The story image as a file, rendered in the background. null until ready (or if it failed). */
function useStoryFile(game: Game): File | null {
  const { db } = useStore()
  const court = courtOf(db, game)
  const [file, setFile] = useState<File | null>(null)
  useEffect(() => {
    let live = true
    renderStory(game, court).then(
      (f) => { if (live) setFile(f) },
      () => { /* no image: the message option still shares the link */ },
    )
    return () => { live = false }
  }, [game, court])
  return file
}

/**
 * 分享到…: LINE / Instagram / 分享到… (the phone's own menu). Instagram then asks 限時動態 or 訊息.
 * (A web page can't see which app is picked inside the phone's menu, so the Instagram question has to
 * come from our own list.) Used by 分享球局 and 分享檔案.
 * `story`: the 1080 × 1920 image for 限時動態, null while it's still being drawn.
 * `image`: share this picture instead of a link (球員卡生成器: the card lives only on the phone, so it has
 * no link). LINE, Instagram 訊息 and 分享到… then all go through the phone's share menu with the picture,
 * where LINE or Instagram is picked; computers download it.
 */
export function ShareOutMenu({ heading, title, text, url = '', linkName = '連結', story, image, onClose }: {
  heading: string
  title: string
  text: string
  url?: string
  /** for the toast after copying, e.g. 球局連結 */
  linkName?: string
  story: File | null
  image?: File | null
  onClose: () => void
}) {
  const { toast } = useUI()
  const [step, setStep] = useState<'apps' | 'instagram'>('apps')
  const hasShare = typeof navigator.share === 'function'

  const share = async (data: ShareData) => {
    try {
      await navigator.share(data)
      onClose()
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast('無法開啟分享選單')
    }
  }
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast(`已複製${linkName}`)
    } catch {
      toast(url)
    }
    onClose()
  }

  /** the picture through the phone's share menu; computers: download it */
  const sendImage = (file: File | null | undefined, done: string) => {
    if (!file) return
    if (navigator.canShare?.({ files: [file] })) return void share({ files: [file] })
    const href = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = href
    a.download = file.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
    toast(done)
    onClose()
  }
  const withImage = image !== undefined

  const toLine = () => {
    if (withImage) return sendImage(image, '已下載圖片，可以在 LINE 傳送')
    window.open(`https://line.me/R/share?text=${encodeURIComponent(`${text}\n${url}`)}`, '_blank', 'noopener')
    onClose()
  }
  // the phone's own share menu, with the link
  const toSystem = () => (withImage ? sendImage(image, '已下載圖片') : hasShare ? void share({ title, text, url }) : void copyLink())
  /**
   * Instagram → 限時動態. In the app: straight into Instagram's story editor with the picture in it.
   * Browsers (or the app without Instagram): the story image alone through the phone's share menu, so
   * Instagram offers 限時動態. Computers: download it.
   */
  const toStory = async () => {
    if (!story) return
    // browsers: the share menu straight from the tap (it may not wait for anything first)
    if (isNative && (await shareToIgStory(story))) return onClose()
    sendImage(story, '已下載限動圖片')
  }
  /**
   * Instagram → 訊息: the link through the phone's share menu. Picking Instagram there opens Instagram's
   * own "send to" list with the link attached: tick friends and send, nothing to paste.
   * (A web page can't open that list by itself.) Computers: copy the link.
   */
  const toIgMessage = () => (withImage ? sendImage(image, '已下載圖片，可以在 Instagram 傳送') : hasShare ? void share({ text, url }) : void copyLink())

  return (
    <div className="out-backdrop" onClick={(e) => { e.stopPropagation(); onClose() }}>
      <div className="out-menu" role="dialog" aria-modal="true" aria-labelledby="out-title" onClick={(e) => e.stopPropagation()}>
        <MenuKeys onEscape={() => (step === 'instagram' ? setStep('apps') : onClose())} />
        {step === 'apps' ? (
          <>
            <h3 id="out-title">{heading}</h3>
            <button type="button" onClick={toLine} disabled={withImage && !image}>LINE</button>
            <button type="button" onClick={() => setStep('instagram')}>Instagram</button>
            <button type="button" onClick={toSystem} disabled={withImage && !image}>分享到…</button>
            <button type="button" onClick={onClose}>取消</button>
          </>
        ) : (
          <>
            <h3 id="out-title">分享到 Instagram</h3>
            <button type="button" onClick={toStory} disabled={!story}>{story ? '限時動態' : <><Bounce />準備限動圖片中</>}</button>
            <button type="button" onClick={toIgMessage} disabled={withImage && !image}>訊息</button>
            <button type="button" onClick={() => setStep('apps')}>返回</button>
          </>
        )}
      </div>
    </div>
  )
}

/** Esc inside the 分享到… list: back one step. */
function MenuKeys({ onEscape }: { onEscape: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onEscape()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onEscape])
  return null
}
