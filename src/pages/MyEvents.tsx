import { Link, useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { useUI } from '../components/ui'
import { IconBack, IconPlus } from '../components/Icons'
import { EventCard } from '../components/EventCard'
import { shortDate } from '../lib/events'
import type { EventStatus, MyEventListing } from '../types'

const EVENT_STATUS: Record<EventStatus, string> = { pending: '審核中', approved: '刊登中', rejected: '需要修改', ended: '已下架' }

/**
 * 刊登賽事 in the 休息室 (/me/events): every 賽事刊登 this account sent, newest first, each with its card
 * and where it stands. One 退回修改 shows the admin's 修改建議 and opens the form filled in with what was
 * sent (/me/events/:id/edit), so nothing has to be typed again. 刊登新賽事 opens /events/new.
 */
export function MyEvents() {
  const { db, withdrawEvent } = useStore()
  const nav = useNavigate()
  const { confirm, toast } = useUI()
  const items = db.myEvents ?? []

  const remove = async (ev: MyEventListing) => {
    const live = ev.status === 'approved'
    const ok = await confirm({
      title: live ? `把「${ev.title}」從首頁撤下？` : ev.status === 'pending' ? `撤回「${ev.title}」？` : `刪除「${ev.title}」？`,
      message: '這則刊登與它的主視覺會一併刪除，無法復原。',
      confirmText: live ? '撤下' : ev.status === 'pending' ? '撤回' : '刪除',
      danger: true,
    })
    if (!ok) return
    const r = await withdrawEvent(ev.id)
    toast(r.ok ? '已刪除' : r.error)
  }

  return (
    <div className="set-page">
      <header className="gmap-head set-head">
        <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/me'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">MY LISTINGS</span>
          <span className="gmap-sub">刊登賽事</span>
        </h1>
      </header>

      <div className="page mye-body">
        <Link to="/events/new" className="mye-new">
          <IconPlus width={20} height={20} /> 刊登新賽事
        </Link>

        {items.length === 0 ? (
          <p className="mye-empty">
            還沒有刊登過賽事。
            <br />
            審核通過的比賽會出現在首頁「打個比賽？」。
          </p>
        ) : (
          <div className="mye-list">
            {items.map((ev) => (
              <article key={ev.id} className={'mye-item ' + ev.status}>
                <EventCard event={ev} preview className="mye-card" />
                <div className="mye-info">
                  <span className="mye-meta">
                    <em className={'evs-status ' + ev.status}>{EVENT_STATUS[ev.status]}</em>
                    {ev.startsOn || ev.endsOn
                      ? `${ev.startsOn ? shortDate(ev.startsOn) : '?'} – ${ev.endsOn ? shortDate(ev.endsOn) : '?'}`
                      : ev.organizer}
                  </span>
                  {ev.status === 'pending' && <p className="mye-text">審核中，結果會出現在通知。</p>}
                  {ev.status === 'approved' && <p className="mye-text">正在首頁「打個比賽？」{ev.endsOn ? `，${shortDate(ev.endsOn)} 後自動下架` : ''}。</p>}
                  {ev.status === 'rejected' && (
                    <div className="evs-advice">
                      <b>修改建議</b>
                      <p>{ev.adminNote || '請檢查內容後重新送出。'}</p>
                    </div>
                  )}
                  {ev.status === 'ended' && ev.adminNote && <p className="mye-text">下架原因：{ev.adminNote}</p>}
                  <div className="mye-acts">
                    {ev.status === 'rejected' && <Link to={`/me/events/${ev.id}/edit`} className="primary">修改內容</Link>}
                    {ev.status === 'pending' && <Link to={`/me/events/${ev.id}/edit`}>編輯</Link>}
                    <button type="button" className="danger" onClick={() => remove(ev)}>
                      {ev.status === 'pending' ? '撤回' : ev.status === 'approved' ? '撤下' : '刪除'}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
