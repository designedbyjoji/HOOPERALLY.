import { useEffect, useMemo, useState } from 'react'
import QRCode from 'qrcode'
import { useMe, useStore } from '../lib/store'
import { friendsOf, userOf } from '../lib/selectors'
import { gameUrl } from '../lib/returnTo'
import type { Game, User } from '../types'
import { Avatar, useUI } from './ui'
import { FigmaCheck, IconSearch, IconSend } from './Icons'

/** The game's link as a white-on-transparent SVG QR code. */
function useQrSvg(text: string) {
  const [svg, setSvg] = useState('')
  useEffect(() => {
    let live = true
    QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#ffffff', light: '#00000000' } })
      .then((s) => { if (live) setSvg(s) })
      .catch(() => { /* leave it empty */ })
    return () => { live = false }
  }, [text])
  return svg
}

const IconShareOut = () => (
  <svg width={22} height={24} viewBox="0 0 22 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M11 15V2M6.5 6.5 11 2l4.5 4.5" />
    <path d="M7 10H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V11a1 1 0 0 0-1-1h-3" />
  </svg>
)

/**
 * UP NEXT · QR · send: sits in the card's top-right corner. The QR is the game itself (screenshot the card
 * for an Instagram story; scanning it opens the game). Tapping opens the share sheet.
 */
export function ShareChip({ game }: { game: Game }) {
  const svg = useQrSvg(gameUrl(game.id))
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="share-chip" onClick={() => setOpen(true)} aria-label="分享球局">
        <span className="share-chip-mark" aria-hidden>UP<br />NEXT</span>
        <span className="share-qr" aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />
        <IconSend width={30} height={30} />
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

  const shareOut = async () => {
    const url = gameUrl(game.id)
    const data = { title: game.title, text: `一起來打球：${game.title}`, url }
    if (navigator.share) {
      try {
        await navigator.share(data)
      } catch {
        /* closed the share sheet */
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
