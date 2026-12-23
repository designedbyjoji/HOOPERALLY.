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

  const [busy, setBusy] = useState<string | null>(null)
  const accept = async (n: Notification) => {
    setBusy(n.id)
    const r = await acceptFriend(n.user.id)
    setBusy(null)
    toast(r.ok ? `你和 ${n.user.displayName} 已成為好友` : r.error)
  }

  return (
    <div className="page">
      <PageHead lines={['NOTICE.', 'BOARD.']} label="通知" />

      {list.length === 0 ? (
        <p className="chat-empty">
          還沒有通知。
          <br />
          有人加你好友、邀請你打球或加入你的球局，都會出現在這裡。
        </p>
      ) : (
        <div className="thread-cards">
          {list.map((n) => {
            const fresh = n.at > seenBefore
            return (
              <div key={n.id} className={'thread-card noti-card' + (fresh ? ' unread' : '')}>
                <Link to={n.kind === 'friend' ? `/user/${n.user.id}` : `/game/${n.game.id}`} className="noti-main">
                  <Avatar user={n.user} size={56} />
                  <div className="thread-text">
                    <b>
                      <span className="ellipsis">{n.user.displayName}</span>
                      {fresh && <i className="unread-dot" aria-hidden />}
                    </b>
                    <span className="noti-line">{line(n)}</span>
                  </div>
                </Link>
                <div className="noti-side">
                  {n.at > 0 && <time dateTime={new Date(n.at).toISOString()}>{timeAgo(n.at)}</time>}
                  {n.kind === 'friend' && (
                    <button type="button" className="glass-chip noti-accept" disabled={busy === n.id} onClick={() => accept(n)}>
                      接受
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function line(n: Notification): string {
  switch (n.kind) {
    case 'friend':
      return '想加你為好友'
    case 'invite':
      return `邀請你加入球局：${n.game.title}`
    case 'joined':
      return `加入了你的球局：${n.game.title}`
  }
}
