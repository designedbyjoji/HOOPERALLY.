import { Link } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { useNotificationCount } from '../lib/notifications'

/** 通知 in a page head's top-right corner: the H. mark, with a spinning stroke when something new came in. */
export function NotiButton() {
  const { db } = useStore()
  const me = useMe()
  const fresh = useNotificationCount(db, me.id)
  return (
    <Link to="/notifications" className={'glass-circle noti-btn' + (fresh ? ' has-new' : '')} aria-label={fresh ? `通知，${fresh} 則新通知` : '通知'}>
      <span className="noti-logo" aria-hidden>H.</span>
    </Link>
  )
}
