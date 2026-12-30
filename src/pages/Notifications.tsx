import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { deleteNotification, markNotificationsSeen, notiSeenAt, notificationsOf, useNotificationsChanged, type Notification } from '../lib/notifications'
import { haptic } from '../lib/haptics'
import { FigmaTrash, IconBall, IconCalendar, IconClose } from '../components/Icons'
import { askToRate } from '../components/RatingPrompts'
import { timeAgo } from '../lib/utils'
import { Avatar, PageHead, useUI } from '../components/ui'

/** 通知: friend requests, game invites, players joining your games, games changed or cancelled, games to rate, 賽事刊登 reviews; newest first. */
export function Notifications() {
  const { db, acceptFriend } = useStore()
  const me = useMe()
  const { toast } = useUI()
  useNotificationsChanged(me.id)
  const list = notificationsOf(db, me.id)
  // the one swiped open (its trash can showing); only one at a time
  const [swiped, setSwiped] = useState<string | null>(null)
  // deleted: folding away before it leaves the list
  const [leaving, setLeaving] = useState<Set<string>>(() => new Set())
  const remove = (n: Notification) => {
    setSwiped(null)
    setLeaving((s) => new Set(s).add(n.id))
    window.setTimeout(() => {
      deleteNotification(me.id, n)
      setLeaving((s) => {
        const next = new Set(s)
        next.delete(n.id)
        return next
      })
    }, 280)
  }
  // What was new when the page opened stays marked while it is open, even though it now counts as seen.
  const [seenBefore] = useState(() => notiSeenAt(me.id) ?? Infinity)
  const newest = list[0]?.at ?? 0
  useEffect(() => {
    if (newest) markNotificationsSeen(me.id, newest)
  }, [me.id, newest])

  // 今天 / 昨天 / …: each group folds; all start open
  const [closed, setClosed] = useState<Set<string>>(() => new Set())
  const toggle = (title: string) =>
    setClosed((prev) => {
      const next = new Set(prev)
      if (!next.delete(title)) next.add(title)
      return next
    })

  const [busy, setBusy] = useState<string | null>(null)
  const accept = async (n: Extract<Notification, { kind: 'friend' }>) => {
    setBusy(n.id)
    const r = await acceptFriend(n.user.id)
    setBusy(null)
    toast(r.ok ? `你和 ${n.user.displayName} 已成為好友` : r.error)
  }

  // Today / yesterday / this week / earlier, like the list is read: newest first.
  const groups: { title: string; items: Notification[] }[] = []
  for (const n of list) {
    const title = groupOf(n.at)
    const last = groups[groups.length - 1]
    if (last?.title === title) last.items.push(n)
    else groups.push({ title, items: [n] })
  }

  return (
    <div className="page">
      <PageHead lines={['NOTIFICATIONS.']} label="通知" />

      {list.length === 0 ? (
        <p className="chat-empty">
          還沒有通知。
          <br />
          有人加你好友、接受你的好友邀請、邀請你打球或加入你的球局、球局異動或取消、球局結束後的評分，或你刊登的賽事有審核結果，都會出現在這裡。
        </p>
      ) : (
        groups.map((g) => {
          const open = !closed.has(g.title)
          return (
            <section key={g.title} className={'noti-group' + (open ? ' open' : '')}>
              <button type="button" className="noti-group-head" aria-expanded={open} onClick={() => toggle(g.title)}>
                <h2>{g.title}</h2>
                <span className="noti-group-count">{g.items.length} 則</span>
                <span className="dmenu-chev noti-chev" aria-hidden>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7" /></svg>
                </span>
              </button>
              <div className="dmenu-fold noti-fold">
                <div className="dmenu-clip" inert={!open}>
                  <div className="noti-list">
                    {g.items.map((n) => {
                      const fresh = n.at > seenBefore
                      const to = linkOf(n, db.games)
                      const body = (
                        <>
                          {n.kind === 'event' ? (
                            <img className="noti-event-pic" src={n.event.image} alt="" />
                          ) : n.kind === 'game' || n.kind === 'rate' ? (
                            <span className="noti-icon" aria-hidden>
                              {n.kind === 'rate' ? <IconBall width={26} height={26} /> : n.notice.kind === 'changed' ? <IconCalendar width={26} height={26} /> : <IconClose width={26} height={26} />}
                            </span>
                          ) : (
                            <Avatar user={n.user} size={52} />
                          )}
                          <p className="noti-text">
                            {n.kind === 'event' ? <EventLine n={n} /> : n.kind === 'game' ? <GameLine n={n} /> : n.kind === 'rate' ? <RateLine n={n} /> : <><b>{n.user.displayName}</b> {line(n)}</>}
                            {n.at > 0 && <time dateTime={new Date(n.at).toISOString()}>{timeAgo(n.at)}</time>}
                          </p>
                          {fresh && <i className="unread-dot" aria-label="新通知" />}
                        </>
                      )
                      return (
                        <SwipeRow key={n.id} open={swiped === n.id} leaving={leaving.has(n.id)} onOpen={(o) => setSwiped(o ? n.id : null)} onDelete={() => remove(n)}>
                        <div className={'noti-card' + (fresh ? ' unread' : '')}>
                          {n.kind === 'rate' ? (
                            <button type="button" className="noti-main" onClick={() => askToRate(n.game.id)}>{body}</button>
                          ) : to ? (
                            <Link to={to} className="noti-main">{body}</Link>
                          ) : (
                            <div className="noti-main">{body}</div>
                          )}
                          {n.kind === 'friend' && (
                            <button type="button" className="glass-chip noti-accept" disabled={busy === n.id} onClick={() => accept(n)}>
                              接受
                            </button>
                          )}
                        </div>
                        </SwipeRow>
                      )
                    })}
                  </div>
                </div>
              </div>
            </section>
          )
        })
      )}
    </div>
  )
}

/** How far the card slides to show the trash can. */
const REVEAL = 84

/**
 * 刪除通知: swipe a card left to show a trash can behind it; tap it to delete. A swipe opens past half
 * the way, a tap elsewhere on an open card closes it. Up and down still scroll the page.
 */
function SwipeRow({ open, leaving, onOpen, onDelete, children }: {
  open: boolean; leaving: boolean; onOpen: (open: boolean) => void; onDelete: () => void; children: ReactNode
}) {
  const [dx, setDx] = useState<number | null>(null)
  const drag = useRef<{ x: number; y: number; base: number; axis: 'x' | 'y' | null; moved: boolean } | null>(null)
  const swallowClick = useRef(false)
  const offset = dx ?? (open ? -REVEAL : 0)

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    drag.current = { x: e.clientX, y: e.clientY, base: open ? -REVEAL : 0, axis: null, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const mx = e.clientX - d.x
    const my = e.clientY - d.y
    if (!d.axis) {
      if (Math.hypot(mx, my) < 8) return
      d.axis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'
      if (d.axis === 'x') e.currentTarget.setPointerCapture(e.pointerId)
    }
    if (d.axis !== 'x') return
    d.moved = true
    // past the trash can (or right of closed) it gives, like iOS
    let next = d.base + mx
    if (next > 0) next = next / 4
    if (next < -REVEAL) next = -REVEAL + (next + REVEAL) / 3
    setDx(next)
  }
  const end = () => {
    const d = drag.current
    drag.current = null
    if (!d?.moved) return
    swallowClick.current = true
    const opened = (dx ?? 0) < -REVEAL / 2
    if (opened && !open) haptic()
    onOpen(opened)
    setDx(null)
  }

  return (
    <div className={'noti-swipe' + (leaving ? ' leaving' : '') + (offset < 0 ? ' revealing' : '')}>
      <div className="noti-swipe-inner">
        <button type="button" className="noti-trash" onClick={onDelete} aria-label="刪除通知" tabIndex={open ? 0 : -1}
          style={{ opacity: Math.min(1, -offset / REVEAL) }}>
          <FigmaTrash width={20} height={24} />
        </button>
        <div
          className={'noti-slide' + (dx === null ? ' settle' : '')}
          style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={end}
          onPointerCancel={end}
          onClickCapture={(e) => {
            // the click that ends a swipe, or a tap on an open card: close it, don't follow the link
            if (swallowClick.current || open) {
              e.preventDefault()
              e.stopPropagation()
              swallowClick.current = false
              if (open) onOpen(false)
            }
          }}
        >
          {children}
        </div>
      </div>
    </div>
  )
}

function groupOf(at: number, now = new Date()): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const day = 24 * 60 * 60 * 1000
  if (at >= today) return '今天'
  if (at >= today - day) return '昨天'
  if (at >= today - 6 * day) return '過去 7 天'
  return '更早'
}

/** Where tapping it goes; null for a cancelled game (nothing left to open). 球局評分 opens its card instead. */
function linkOf(n: Notification, games: { id: string }[]): string | null {
  // 退回修改 opens the form filled in with what they sent; the rest, their listings
  if (n.kind === 'event') return n.event.status === 'rejected' ? `/me/events/${n.event.id}/edit` : '/me/events'
  if (n.kind === 'game') return n.notice.kind === 'changed' && games.some((g) => g.id === n.notice.gameId) ? `/game/${n.notice.gameId}` : null
  if (n.kind === 'rate') return null
  return n.kind === 'friend' || n.kind === 'accepted' ? `/user/${n.user.id}` : `/game/${n.game.id}`
}

/** 球局異動 / 球局已取消: the same words as the push. */
function GameLine({ n }: { n: Extract<Notification, { kind: 'game' }> }) {
  const { kind, title, detail } = n.notice
  if (kind === 'changed') return <><b>球局異動</b> 「{title}」改為 {detail}，請與發起者確認時間與地點</>
  return <><b>球局已取消</b> 「{title}」（{detail}）{kind === 'host_deleted' ? '因發起人刪除帳號而取消' : '已被發起人取消'}</>
}

function RateLine({ n }: { n: Extract<Notification, { kind: 'rate' }> }) {
  return <><b>為剛剛的球局評分</b> 「{n.game.title}」已結束，為這場球局評分，並認識一起打球的球友吧！</>
}

/** 賽事刊登's review: 刊登成功, 需要修改 with the admin's 修改建議, or 下架 with the reason. */
function EventLine({ n }: { n: Extract<Notification, { kind: 'event' }> }) {
  const { title, status, adminNote } = n.event
  if (status === 'approved') return <><b>刊登成功</b> 你的賽事「{title}」已經刊登在首頁「打個比賽？」</>
  if (status === 'rejected') {
    return (
      <>
        <b>需要修改</b> 「{title}」修改後就能重新送出審核，點這裡直接修改
        {adminNote && <span className="noti-advice">修改建議：{adminNote}</span>}
      </>
    )
  }
  return (
    <>
      <b>已下架</b> 「{title}」已從首頁下架
      {adminNote && <span className="noti-advice">原因：{adminNote}</span>}
    </>
  )
}

function line(n: Exclude<Notification, { kind: 'event' | 'game' | 'rate' }>): string {
  switch (n.kind) {
    case 'friend':
      return '想加你為好友'
    case 'accepted':
      return '接受了你的好友邀請，你們現在是好友了'
    case 'invite':
      return `邀請你加入球局：${n.game.title}`
    case 'joined':
      return `加入了你的球局：${n.game.title}`
  }
}
