import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMe } from '../lib/store'
import { isAdmin } from '../lib/admin'
import { PageHead, useUI } from '../components/ui'
import { CardViewer, REPORT_REASONS } from '../components/KeptCards'
import { USER_REPORT_REASONS } from '../components/ReportUser'
import type { CardReportReason, EventStatus, UserReportReason } from '../types'
import { EventCard } from '../components/EventCard'
import { shortDate } from '../lib/events'
import { apiUrl } from '../lib/native'
import { previewPrompt } from '../components/RatingPrompts'

interface Totals {
  users: number
  google: number
  apple: number
  line: number
  complete: number
  today: number
  week: number
  games: number
  joins: number
  messages: number
  friendships: number
  push: number
}

interface AdminUser {
  id: string
  name: string
  handle: string
  provider: 'google' | 'line' | 'apple'
  avatar: string | null
  complete: boolean
  createdAt: string
  hosted: number
  joined: number
  suspended?: boolean
}

/** A 用戶檢舉: a player, or one of their messages, reported by another (api/admin.ts) */
interface UserReport {
  id: string
  reason: UserReportReason
  note: string
  messageText: string
  aboutMessage: boolean
  done: boolean
  createdAt: string
  reportedId: string
  reportedName: string
  reportedHandle: string
  reportedAvatar: string | null
  reportedSuspended: boolean
  reportedTimes: number
  /** null once the reporter deleted their account */
  reporterId: string | null
  reporterName: string | null
}

/** A 球員卡 someone 檢舉 (api/admin.ts) */
interface ReportedCard {
  id: string
  name: string
  front: string
  back: string
  isPublic: boolean
  hidden: boolean
  ownerId: string
  ownerName: string
  reports: number
  reasons: Partial<Record<CardReportReason, number>>
}

/** 用戶回饋 from 聯繫開發者 (api/admin.ts) */
interface FeedbackItem {
  id: string
  kind: 'idea' | 'bug' | 'other' | 'app'
  body: string
  device: string
  done: boolean
  createdAt: string
  userId: string
  userName: string
  handle: string
  avatar: string | null
}

/** A 賽事刊登 waiting for review, on Home, or done with (api/admin.ts) */
interface AdminEvent {
  id: string
  title: string
  subtitle: string
  tagline1: string
  tagline2: string
  image: string
  url: string
  organizer: string
  contact: string
  startsOn: string | null
  endsOn: string | null
  note: string
  status: EventStatus
  adminNote: string
  createdAt: string
  consentedAt: string
  userId: string
  userName: string
  handle: string
}

interface Stats {
  totals: Totals
  daily: { day: string; n: number }[]
  users: AdminUser[]
  reports?: ReportedCard[]
  feedback?: FeedbackItem[]
  events?: AdminEvent[]
  userReports?: UserReport[]
}

const FEEDBACK_KIND: Record<FeedbackItem['kind'], string> = { idea: '功能建議', bug: '問題回報', other: '其他', app: 'App 評價' }

const DAYS = 30

/** Taiwan-time YYYY-MM-DD for the last DAYS days, oldest first. */
function lastDays(): string[] {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' })
  const out: string[] = []
  for (let i = DAYS - 1; i >= 0; i--) out.push(fmt.format(new Date(Date.now() - i * 86400000)))
  return out
}

const joinedAt = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
})

/** 管理後台: user counts and signups, only for the site owner (see api/admin.ts). */
export function Admin() {
  const me = useMe()
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState('')

  const load = () => {
    fetch(apiUrl('/api/admin'), { credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 404 ? '沒有權限' : '讀取失敗，請稍後再試')
        setStats((await res.json()) as Stats)
        setError('')
      })
      .catch((e: Error) => setError(e.message))
  }
  useEffect(() => {
    if (isAdmin(me.id)) load()
  }, [me.id])

  if (!isAdmin(me.id)) return <Navigate to="/" replace />

  return (
    <div className="page admin">
      <PageHead
        lines={['ADMIN.', 'BOARD.']}
        label="管理後台"
        right={<button className="admin-refresh" onClick={load}>重新整理</button>}
      />

      {error && <p className="form-error" role="alert">{error}</p>}
      {!stats && !error && <p className="admin-muted">讀取中…</p>}

      {/* the cards the app puts up by itself (components/RatingPrompts.tsx), to look at without waiting for them */}
      <section>
        <h2 className="admin-title">彈出視窗預覽 <small>不會送出任何資料</small></h2>
        <div className="admin-preview">
          <button type="button" className="glass-chip" onClick={() => previewPrompt('game')}>球局評分・認識新球友</button>
          <button type="button" className="glass-chip" onClick={() => previewPrompt('app')}>評價我們</button>
        </div>
      </section>

      {stats && (
        <>
          <section className="admin-hero">
            <span>總用戶數</span>
            <b>{stats.totals.users}</b>
            <small>今天 +{stats.totals.today} · 近 7 天 +{stats.totals.week}</small>
          </section>

          <div className="admin-tiles">
            <Tile label="Google 登入" value={stats.totals.google} />
            <Tile label="LINE 登入" value={stats.totals.line} />
            {/* Only from the iOS app; hidden until someone uses it, so the grid stays even. */}
            {stats.totals.apple > 0 && <Tile label="Apple 登入" value={stats.totals.apple} />}
            <Tile label="完成檔案" value={stats.totals.complete} />
            <Tile label="球局" value={stats.totals.games} />
            <Tile label="報名人次" value={stats.totals.joins} />
            <Tile label="訊息" value={stats.totals.messages} />
            <Tile label="好友關係" value={stats.totals.friendships} />
            <Tile label="開啟推播裝置" value={stats.totals.push} />
          </div>

          <SignupChart daily={stats.daily} />

          {stats.events && <EventListings items={stats.events} reload={load} />}

          {stats.feedback && <UserFeedback items={stats.feedback} reload={load} />}

          {stats.userReports && <UserReports items={stats.userReports} reload={load} />}

          {stats.reports && <CardReports reports={stats.reports} reload={load} />}

          <section>
            <h2 className="admin-title">用戶列表 <small>新到舊</small></h2>
            <div className="admin-users">
              {stats.users.map((u) => (
                <Link key={u.id} to={`/user/${u.id}`} className="admin-user">
                  {u.avatar ? <img src={u.avatar} alt="" /> : <i>{u.name.slice(0, 1)}</i>}
                  <div className="admin-user-main">
                    <b>{u.name}</b>
                    <span>
                      @{u.handle} · {u.provider === 'line' ? 'LINE' : u.provider === 'apple' ? 'Apple' : 'Google'}
                      {!u.complete && ' · 未完成檔案'}
                      {u.suspended && ' · 已停權'}
                    </span>
                  </div>
                  <div className="admin-user-side">
                    <span>{joinedAt.format(new Date(u.createdAt))}</span>
                    <span>開團 {u.hosted} · 報名 {u.joined}</span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  )
}

/**
 * 用戶檢舉: open ones first. 已處理 moves one down (and can be undone). 停權 stops the player from hosting, joining,
 * messaging and friending, and takes their games out of others' 球局地圖; it closes all their reports. 解除停權 lifts it.
 */
function UserReports({ items, reload }: { items: UserReport[]; reload: () => void }) {
  const { confirm, toast } = useUI()
  const open = items.filter((r) => !r.done).length
  const label = (id: UserReportReason) => USER_REPORT_REASONS.find((r) => r.id === id)?.label ?? id

  const post = async (type: 'reportDone' | 'reportOpen' | 'suspendUser' | 'unsuspendUser', id: string) => {
    const res = await fetch(apiUrl('/api/admin'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ type, id }),
    }).catch(() => null)
    const data = (await res?.json().catch(() => ({}))) as { error?: string } | undefined
    if (!res?.ok) return toast(data?.error || '操作失敗，請稍後再試')
    if (type === 'suspendUser') toast('已停權')
    if (type === 'unsuspendUser') toast('已解除停權')
    reload()
  }
  const suspend = async (r: UserReport) => {
    const sure = await confirm({
      title: `停權 ${r.reportedName}？`,
      message: '對方將無法發起或加入球局、傳送訊息與加好友，他開的球局也不會出現在其他人的球局地圖。這位用戶的檢舉會全部標為已處理。之後可以解除停權。',
      confirmText: '停權',
      danger: true,
    })
    if (sure) post('suspendUser', r.reportedId)
  }

  return (
    <section>
      <h2 className="admin-title">用戶檢舉 <small>{open ? `${open} 則待處理` : '沒有待處理'}・共 {items.length} 則</small></h2>
      {items.length === 0 ? (
        <p className="admin-muted">目前沒有人被檢舉。</p>
      ) : (
        <div className="admin-users">
          {items.map((r) => (
            <div key={r.id} className={'admin-user admin-fb' + (r.done ? ' done' : '')}>
              <Link to={`/user/${r.reportedId}`} aria-label={r.reportedName}>
                {r.reportedAvatar ? <img src={r.reportedAvatar} alt="" className="admin-fb-avatar" /> : <i className="admin-fb-avatar">{r.reportedName.slice(0, 1)}</i>}
              </Link>
              <div className="admin-user-main">
                <b>
                  <Link to={`/user/${r.reportedId}`}>{r.reportedName}</Link>
                  {r.reportedSuspended && <em className="cs-tag down">已停權</em>}
                </b>
                <span className="admin-fb-meta">
                  <em className="admin-fb-kind bug">{label(r.reason)}</em>
                  @{r.reportedHandle} · 被檢舉 {r.reportedTimes} 次 · {joinedAt.format(new Date(r.createdAt))}
                </span>
                {r.aboutMessage && <p className="admin-fb-body">訊息：「{r.messageText}」</p>}
                {r.note && <p className="admin-fb-body">說明：{r.note}</p>}
                <span className="admin-fb-device">
                  檢舉人：{r.reporterId ? <Link to={`/user/${r.reporterId}`}>{r.reporterName}</Link> : '已刪除帳號'}
                </span>
              </div>
              <div className="admin-report-acts">
                {r.reportedSuspended ? (
                  <button type="button" onClick={() => post('unsuspendUser', r.reportedId)}>解除停權</button>
                ) : (
                  <button type="button" className="danger" onClick={() => suspend(r)}>停權</button>
                )}
                {r.done ? (
                  <button type="button" onClick={() => post('reportOpen', r.id)}>未處理</button>
                ) : (
                  <button type="button" onClick={() => post('reportDone', r.id)}>已處理</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

/** 球員卡檢舉: open (still shown) first. 下架 takes a card off its owner's HOOPER 檔案; 忽略 clears its reports. */
function CardReports({ reports, reload }: { reports: ReportedCard[]; reload: () => void }) {
  const { confirm, toast } = useUI()
  const [viewing, setViewing] = useState<ReportedCard | null>(null)
  const open = reports.filter((c) => !c.hidden).length

  const act = async (type: 'hideCard' | 'restoreCard' | 'dismissCard', c: ReportedCard) => {
    if (type === 'hideCard' && !(await confirm({ title: `下架「${c.name || '未命名'}」？`, message: '這張卡會從主人的 HOOPER 檔案移除，主人也無法再公開它。', confirmText: '下架', danger: true }))) return
    const res = await fetch(apiUrl('/api/admin'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ type, id: c.id }),
    }).catch(() => null)
    if (!res?.ok) return toast('操作失敗，請稍後再試')
    toast({ hideCard: '已下架', restoreCard: '已恢復', dismissCard: '已忽略檢舉' }[type])
    setViewing(null)
    reload()
  }

  const reasonText = (c: ReportedCard) =>
    REPORT_REASONS.filter((r) => c.reasons?.[r.id]).map((r) => r.label).join('、')

  return (
    <section>
      <h2 className="admin-title">球員卡檢舉 <small>{open ? `${open} 張待處理` : '沒有待處理'}</small></h2>
      {reports.length === 0 ? (
        <p className="admin-muted">目前沒有被檢舉的球員卡。</p>
      ) : (
        <div className="admin-users">
          {reports.map((c) => (
            <div key={c.id} className={'admin-user admin-report' + (c.hidden ? ' done' : '')}>
              <button type="button" className="admin-report-pic" onClick={() => setViewing(c)} aria-label="查看卡片">
                <img src={c.front} alt="" />
              </button>
              <div className="admin-user-main">
                <b>{c.name || '未命名'} {c.hidden && <em className="cs-tag down">已下架</em>}</b>
                <span><Link to={`/user/${c.ownerId}`}>{c.ownerName}</Link> · {c.reports} 次檢舉</span>
                <span>{reasonText(c)}</span>
              </div>
              <div className="admin-report-acts">
                {c.hidden ? (
                  <button type="button" onClick={() => act('restoreCard', c)}>恢復</button>
                ) : (
                  <>
                    <button type="button" className="danger" onClick={() => act('hideCard', c)}>下架</button>
                    <button type="button" onClick={() => act('dismissCard', c)}>忽略</button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {viewing && (
        <CardViewer
          card={{ team: '', number: '', ...viewing }}
          title={`${viewing.name || '未命名'}・${viewing.ownerName}`}
          onClose={() => setViewing(null)}
        >
          <div className="btn-pair">
            {viewing.hidden ? (
              <button type="button" className="btn btn-ghost" onClick={() => act('restoreCard', viewing)}>恢復</button>
            ) : (
              <button type="button" className="btn btn-ghost" onClick={() => act('hideCard', viewing)}><span className="pl-danger">下架</span></button>
            )}
            <button type="button" className="btn btn-primary" onClick={() => setViewing(null)}>關閉</button>
          </div>
        </CardViewer>
      )}
    </section>
  )
}

/**
 * 用戶回饋: what players sent from 聯繫開發者, open ones first. 回覆 opens a chat with the player;
 * 已處理 moves it down (and can be undone).
 */
function UserFeedback({ items, reload }: { items: FeedbackItem[]; reload: () => void }) {
  const { toast } = useUI()
  const open = items.filter((f) => !f.done).length

  const mark = async (f: FeedbackItem, done: boolean) => {
    const res = await fetch(apiUrl('/api/admin'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ type: done ? 'feedbackDone' : 'feedbackOpen', id: f.id }),
    }).catch(() => null)
    if (!res?.ok) return toast('操作失敗，請稍後再試')
    reload()
  }

  return (
    <section>
      <h2 className="admin-title">用戶回饋 <small>{open ? `${open} 則未處理` : '沒有未處理'}・共 {items.length} 則</small></h2>
      {items.length === 0 ? (
        <p className="admin-muted">還沒有人送出回饋。</p>
      ) : (
        <div className="admin-users">
          {items.map((f) => (
            <div key={f.id} className={'admin-user admin-fb' + (f.done ? ' done' : '')}>
              <Link to={`/user/${f.userId}`} aria-label={f.userName}>
                {f.avatar ? <img src={f.avatar} alt="" className="admin-fb-avatar" /> : <i className="admin-fb-avatar">{f.userName.slice(0, 1)}</i>}
              </Link>
              <div className="admin-user-main">
                <b><Link to={`/user/${f.userId}`}>{f.userName}</Link></b>
                <span className="admin-fb-meta">
                  <em className={'admin-fb-kind ' + f.kind}>{FEEDBACK_KIND[f.kind] ?? f.kind}</em>
                  @{f.handle} · {joinedAt.format(new Date(f.createdAt))}
                </span>
                <p className="admin-fb-body">{f.body}</p>
                {f.kind === 'bug' && f.device && <span className="admin-fb-device">{f.device}</span>}
              </div>
              <div className="admin-report-acts">
                <Link to={`/chat/${f.userId}`} className="admin-fb-reply">回覆</Link>
                {f.done ? (
                  <button type="button" onClick={() => mark(f, false)}>未處理</button>
                ) : (
                  <button type="button" onClick={() => mark(f, true)}>已處理</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

const EVENT_STATUS: Record<EventStatus, string> = { pending: '待審核', approved: '刊登中', rejected: '已退回修改', ended: '已下架' }

/**
 * 賽事刊登: what organizers sent from /events/new, waiting ones first. Each shows the card as Home would.
 * 通過 puts it on Home's「打個比賽？」. 退回修改 asks for the 修改建議 (what to change): the organizer gets it as a push
 * and a 通知, and edits what they sent from there. 下架 can carry a reason, shown the same way.
 */
function EventListings({ items, reload }: { items: AdminEvent[]; reload: () => void }) {
  const { confirm, toast } = useUI()
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [returning, setReturning] = useState<AdminEvent | null>(null)
  const pending = items.filter((e) => e.status === 'pending').length
  const live = items.filter((e) => e.status === 'approved').length

  const act = async (type: 'approveEvent' | 'rejectEvent' | 'endEvent' | 'deleteEvent', e: AdminEvent, note = notes[e.id] ?? '') => {
    if (type === 'deleteEvent' && !(await confirm({ title: `刪除「${e.title}」？`, message: '刊登與主視覺會永久刪除，主辦方的「我的刊登」也看不到。', confirmText: '刪除', danger: true }))) return
    if (type === 'endEvent' && !(await confirm({ title: `把「${e.title}」從首頁下架？`, confirmText: '下架', danger: true }))) return
    const res = await fetch(apiUrl('/api/admin'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ type, id: e.id, note }),
    }).catch(() => null)
    if (!res?.ok) return toast('操作失敗，請稍後再試')
    toast({ approveEvent: '已刊登到首頁', rejectEvent: '已退回，已通知主辦方修改', endEvent: '已下架', deleteEvent: '已刪除' }[type])
    setReturning(null)
    reload()
  }

  return (
    <section>
      <h2 className="admin-title">賽事刊登 <small>{pending ? `${pending} 則待審核` : '沒有待審核'}・刊登中 {live} 則</small></h2>
      {items.length === 0 ? (
        <p className="admin-muted">還沒有人送出賽事刊登。</p>
      ) : (
        <div className="admin-events">
          {items.map((e) => (
            <article key={e.id} className={'admin-event ' + e.status}>
              <EventCard event={e} preview className="admin-event-card" />
              <div className="admin-event-info">
                <span className="admin-event-meta">
                  <em className={'evs-status ' + e.status}>{EVENT_STATUS[e.status]}</em>
                  {joinedAt.format(new Date(e.createdAt))} 送出
                </span>
                <dl>
                  <dt>主辦單位</dt><dd>{e.organizer}</dd>
                  <dt>聯絡方式</dt><dd>{e.contact}</dd>
                  <dt>送出帳號</dt><dd><Link to={`/user/${e.userId}`}>{e.userName}</Link> @{e.handle}</dd>
                  <dt>比賽日期</dt><dd>{e.startsOn || e.endsOn ? `${e.startsOn ? shortDate(e.startsOn) : '?'} – ${e.endsOn ? shortDate(e.endsOn) : '?'}` : '未填'}</dd>
                  <dt>賽事連結</dt><dd><a href={e.url} target="_blank" rel="noopener noreferrer">{e.url}</a></dd>
                  <dt>刊登授權</dt><dd>已同意・{joinedAt.format(new Date(e.consentedAt))}</dd>
                  {e.note && (<><dt>備註</dt><dd className="admin-fb-body">{e.note}</dd></>)}
                  {e.adminNote && (<><dt>{e.status === 'pending' ? '上次的建議' : '審核說明'}</dt><dd className="admin-fb-body">{e.adminNote}</dd></>)}
                </dl>
                {e.status === 'approved' && (
                  <input
                    className="admin-event-note"
                    value={notes[e.id] ?? ''}
                    maxLength={300}
                    placeholder="下架原因（選填，主辦方會在通知看到）"
                    onChange={(ev) => setNotes((n) => ({ ...n, [e.id]: ev.target.value }))}
                  />
                )}
                <div className="admin-event-acts">
                  {e.status === 'pending' && (
                    <>
                      <button type="button" className="primary" onClick={() => act('approveEvent', e)}>通過・刊登</button>
                      <button type="button" className="danger" onClick={() => setReturning(e)}>退回修改</button>
                    </>
                  )}
                  {e.status === 'approved' && <button type="button" className="danger" onClick={() => act('endEvent', e)}>下架</button>}
                  {e.status === 'ended' && <button type="button" onClick={() => act('approveEvent', e)}>重新刊登</button>}
                  <button type="button" onClick={() => act('deleteEvent', e)}>刪除</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {returning && <ReturnSheet event={returning} onSend={(note) => act('rejectEvent', returning, note)} onClose={() => setReturning(null)} />}
    </section>
  )
}

/** 退回修改: write what the organizer should change; they get it as a push and a 通知, and edit from there. */
function ReturnSheet({ event, onSend, onClose }: { event: AdminEvent; onSend: (note: string) => Promise<void>; onClose: () => void }) {
  const [note, setNote] = useState(event.adminNote)
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    await onSend(note.trim())
    setBusy(false)
  }
  return (
    <div className="sheet-backdrop" onClick={busy ? undefined : onClose}>
      <div className="sheet admin-return" role="dialog" aria-modal="true" aria-labelledby="admin-return-title" onClick={(ev) => ev.stopPropagation()}>
        <h2 id="admin-return-title">退回修改・{event.title}</h2>
        <p className="admin-return-sub">寫下需要修改的地方，主辦方會收到推播與通知，並可直接從原本的內容修改後重新送出。</p>
        <textarea
          className="admin-return-area"
          rows={5}
          autoFocus
          value={note}
          maxLength={500}
          placeholder="例：主視覺解析度太低，請換一張橫式的圖；Slogan 請改成英文。"
          onChange={(ev) => setNote(ev.target.value)}
        />
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>取消</button>
          <button type="button" className="btn btn-primary" onClick={send} disabled={busy || !note.trim()}>{busy ? '送出中…' : '送出建議'}</button>
        </div>
      </div>
    </div>
  )
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="admin-tile">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  )
}

function SignupChart({ daily }: { daily: Stats['daily'] }) {
  const byDay = new Map(daily.map((d) => [d.day, d.n]))
  const days = lastDays().map((day) => ({ day, n: byDay.get(day) ?? 0 }))
  const max = Math.max(1, ...days.map((d) => d.n))
  return (
    <section>
      <h2 className="admin-title">每日新註冊 <small>近 {DAYS} 天</small></h2>
      <div className="admin-chart" role="img" aria-label={`近 ${DAYS} 天每日新註冊人數`}>
        {days.map((d) => (
          <div key={d.day} className="admin-bar" title={`${d.day.slice(5).replace('-', '/')}：${d.n} 人`}>
            {d.n > 0 && <em>{d.n}</em>}
            <i style={{ height: `${(d.n / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="admin-chart-axis">
        <span>{days[0].day.slice(5).replace('-', '/')}</span>
        <span>今天</span>
      </div>
    </section>
  )
}
