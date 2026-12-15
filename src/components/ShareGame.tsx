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
  const [menu, setMenu] = useState<null | 'apps' | 'instagram'>(null)
  // The story image is made as soon as the sheet opens: the phone's share menu must open straight from
  // a tap, with no waiting in between, or the browser blocks it.
  const story = useStoryFile(game)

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

  const url = gameUrl(game.id)
  const text = `一起來打球！${game.title}`
  const hasShare = typeof navigator.share === 'function'
  // 分享到… opens our list: LINE / Instagram / 分享到… (the phone's own menu). Instagram then asks
  // 限時動態 or 訊息. (A web page can't see which app is picked inside the phone's menu, so the
  // Instagram question has to come from our own list.)

  const share = async (data: ShareData) => {
    try {
      await navigator.share(data)
      setMenu(null)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast('無法開啟分享選單')
    }
  }
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast('已複製球局連結')
    } catch {
      toast(url)
    }
    setMenu(null)
  }

  const toLine = () => {
    window.open(`https://line.me/R/share?text=${encodeURIComponent(`${text}\n${url}`)}`, '_blank', 'noopener')
    setMenu(null)
  }
  // the phone's own share menu, with the link
  const toSystem = () => (hasShare ? void share({ title: game.title, text, url }) : void copyLink())
  // Instagram → 限時動態: the story image alone, so Instagram offers 限時動態. Computers: download it.
  const toStory = () => {
    if (!story) return
    if (navigator.canShare?.({ files: [story] })) return void share({ files: [story] })
    const href = URL.createObjectURL(story)
    const a = document.createElement('a')
    a.href = href
    a.download = story.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
    toast('已下載限動圖片')
    setMenu(null)
  }
  /**
   * Instagram → 訊息: copy the link, then open Instagram's direct inbox; the player picks a friend and
   * pastes. (Instagram has no web link that opens a message with text filled in, as LINE does.)
   * Phones: the instagram:// app link; if the app didn't open (page still showing after a moment),
   * the inbox on instagram.com instead. Computers: instagram.com in a new tab.
   * Both the copy and the app link start right inside the tap, as browsers require.
   */
  const toIgMessage = () => {
    navigator.clipboard?.writeText(url).then(
      () => toast('已複製網址，到 Instagram 選好友後貼上'),
      () => toast('無法複製網址，請手動複製：' + url),
    )
    setMenu(null)
    const web = 'https://www.instagram.com/direct/inbox/'
    const phone = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    if (!phone) return void window.open(web, '_blank', 'noopener')
    const fallback = window.setTimeout(() => {
      if (document.visibilityState === 'visible') window.location.href = web
    }, 1500)
    const left = () => { if (document.visibilityState === 'hidden') window.clearTimeout(fallback) }
    document.addEventListener('visibilitychange', left, { once: true })
    window.location.href = 'instagram://direct-inbox'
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
          <button type="button" className="share-out" onClick={() => setMenu('apps')}>
            <IconShareOut /> 分享到…
          </button>
          <button type="button" className="share-send" onClick={send} disabled={!picked.size}>
            <IconSend width={24} height={24} /> {picked.size > 1 ? `分享 (${picked.size})` : '分享'}
          </button>
        </footer>
      </div>

      {menu && (
        <div className="out-backdrop" onClick={(e) => { e.stopPropagation(); setMenu(null) }}>
          <div className="out-menu" role="dialog" aria-modal="true" aria-labelledby="out-title" onClick={(e) => e.stopPropagation()}>
            <MenuKeys onEscape={() => setMenu(menu === 'instagram' ? 'apps' : null)} />
            {menu === 'apps' ? (
              <>
                <h3 id="out-title">分享球局</h3>
                <button type="button" onClick={toLine}>LINE</button>
                <button type="button" onClick={() => setMenu('instagram')}>Instagram</button>
                <button type="button" onClick={toSystem}>分享到…</button>
                <button type="button" onClick={() => setMenu(null)}>取消</button>
              </>
            ) : (
              <>
                <h3 id="out-title">分享到 Instagram</h3>
                <button type="button" onClick={toStory} disabled={!story}>{story ? '限時動態' : '準備限動圖片中…'}</button>
                <button type="button" onClick={toIgMessage}>訊息</button>
                <button type="button" onClick={() => setMenu('apps')}>返回</button>
              </>
            )}
          </div>
        </div>
      )}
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

/** Esc inside the 分享到… list: back one step. */
function MenuKeys({ onEscape }: { onEscape: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onEscape()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onEscape])
  return null
}
