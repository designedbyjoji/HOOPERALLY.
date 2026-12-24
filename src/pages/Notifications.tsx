import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { markNotificationsSeen, notiSeenAt, notificationsOf, type Notification } from '../lib/notifications'
import { timeAgo } from '../lib/utils'
import { Avatar, PageHead, useUI } from '../components/ui'

/** 通知: friend requests, game invites and players joining your games, newest first. */
export function Notifications() {
  const { db, acceptFriend } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const list = notificationsOf(db, me.id)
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
          有人加你好友、接受你的好友邀請、邀請你打球或加入你的球局，或你刊登的賽事有審核結果，都會出現在這裡。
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
                      return (
                        <div key={n.id} className={'noti-card' + (fresh ? ' unread' : '')}>
                          <Link to={linkOf(n)} className="noti-main">
                            {n.kind === 'event' ? (
                              <img className="noti-event-pic" src={n.event.image} alt="" />
                            ) : (
                              <Avatar user={n.user} size={52} />
                            )}
                            <p className="noti-text">
                              {n.kind === 'event' ? <EventLine n={n} /> : <><b>{n.user.displayName}</b> {line(n)}</>}
                              {n.at > 0 && <time dateTime={new Date(n.at).toISOString()}>{timeAgo(n.at)}</time>}
                            </p>
                            {fresh && <i className="unread-dot" aria-label="新通知" />}
                          </Link>
                          {n.kind === 'friend' && (
                            <button type="button" className="glass-chip noti-accept" disabled={busy === n.id} onClick={() => accept(n)}>
                              接受
                            </button>
                          )}
                        </div>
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

function groupOf(at: number, now = new Date()): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const day = 24 * 60 * 60 * 1000
  if (at >= today) return '今天'
  if (at >= today - day) return '昨天'
  if (at >= today - 6 * day) return '過去 7 天'
  return '更早'
}

function linkOf(n: Notification): string {
  // 退回修改 opens the form filled in with what they sent; the rest, their listings
  if (n.kind === 'event') return n.event.status === 'rejected' ? `/me/events/${n.event.id}/edit` : '/me/events'
  return n.kind === 'friend' || n.kind === 'accepted' ? `/user/${n.user.id}` : `/game/${n.game.id}`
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

function line(n: Exclude<Notification, { kind: 'event' }>): string {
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
