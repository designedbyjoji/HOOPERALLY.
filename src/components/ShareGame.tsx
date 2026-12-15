import { useEffect, useMemo, useState } from 'react'
import { useMe, useStore } from '../lib/store'
import { courtOf, friendsOf, userOf } from '../lib/selectors'
import { renderStory } from '../lib/storyImage'
import { gameUrl } from '../lib/returnTo'
import type { Game, User } from '../types'
import { Avatar, useUI } from './ui'
import { FigmaCheck, IconSearch, IconSend } from './Icons'

const IconShareOut = () => (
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
      {open && <ShareSheet game={game} onClose={() => setOpen(false)} />}
    </>
  )
}

/** SHARE / 分享: pick friends and send them the game in chat, or hand the link to another app. */
function ShareSheet({ game, onClose }: { game: Game; onClose: () => void }) {
  const { db, shareGame } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  // The story image is made as soon as the sheet opens: the phone's share menu must open straight from
  // a tap, with no waiting in between, or the browser blocks it.
  const story = useStoryFile(game)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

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

  // With a search: any player in HOOPERALLY. (the suggested ones first).
  const query = q.trim().toLowerCase()
  const shown = useMemo(() => {
    if (!query) {
      // keep anyone picked from a search visible once the search is cleared
      const extra = [...picked].filter((id) => !suggested.some((u) => u.id === id)).map((id) => userOf(db, id)).filter((u): u is User => !!u)
      return [...extra, ...suggested]
    }
    const match = (u: User) => u.displayName.toLowerCase().includes(query) || u.handle?.toLowerCase().includes(query)
    const rank = (u: User) => (suggested.some((x) => x.id === u.id) ? 0 : 1)
    return db.users.filter((u) => u.id !== me.id && u.profileComplete && match(u)).sort((a, b) => rank(a) - rank(b)).slice(0, 40)
  }, [query, suggested, picked, db, me.id])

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
    toast('分享中…')
    const r = await shareGame(game.id, [...picked])
    toast(r.ok ? `已分享給 ${n} 位球友` : r.error)
  }

  /**
   * 分享到…: straight to the phone's own share menu, like Retro. A web page can't tell which app gets
   * picked there, so we hand over both the story image and the link: Instagram then asks itself whether
   * it goes to 限時動態 or a message; 訊息 / LINE get the image with the invite text and link.
   * No share menu (most computers): copy the link.
   */
  const shareOut = async () => {
    const url = gameUrl(game.id)
    const text = `一起來打球！${game.title}\n${url}`
    const data: ShareData | null =
      story && navigator.canShare?.({ files: [story], text })
        ? { files: [story], text }
        : typeof navigator.share === 'function'
          ? { title: game.title, text: `一起來打球！${game.title}`, url }
          : null
    if (data) {
      try {
        await navigator.share(data)
      } catch (e) {
        if ((e as Error).name !== 'AbortError') toast('無法開啟分享選單')
      }
      return
    }
    try {
      await navigator.clipboard.writeText(url)
      toast('已複製球局連結')
    } catch {
      toast(url)
    }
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
            <span className="gmap-sub">分享</span>
          </h2>
        </header>

        <label className="share-search">
          <input type="search" placeholder="查詢任何球友" value={q} onChange={(e) => setQ(e.target.value)} aria-label="查詢任何球友" />
          <IconSearch width={20} height={20} />
        </label>

        {shown.length === 0 ? (
          <p className="share-empty">{query ? `找不到「${q.trim()}」` : '搜尋球友的名字，或用「分享到…」把連結傳出去'}</p>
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
          <button type="button" className="share-out" onClick={shareOut}>
            <IconShareOut /> 分享到…
          </button>
          <button type="button" className="share-send" onClick={send} disabled={!picked.size}>
            <IconSend width={24} height={24} /> {picked.size > 1 ? `分享 (${picked.size})` : '分享'}
          </button>
        </footer>
      </div>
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
      (b) => { if (live) setFile(new File([b], `hooperally-${game.id}.png`, { type: 'image/png' })) },
      () => { /* no image: the message option still shares the link */ },
    )
    return () => { live = false }
  }, [game, court])
  return file
}
