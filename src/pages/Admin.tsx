import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMe } from '../lib/store'
import { isAdmin } from '../lib/admin'
import { PageHead, useUI } from '../components/ui'
import { CardViewer, REPORT_REASONS } from '../components/KeptCards'
import type { CardReportReason } from '../types'
import { apiUrl } from '../lib/native'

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
  kind: 'idea' | 'bug' | 'other'
  body: string
  device: string
  done: boolean
  createdAt: string
  userId: string
  userName: string
  handle: string
  avatar: string | null
}

interface Stats {
  totals: Totals
  daily: { day: string; n: number }[]
  users: AdminUser[]
  reports?: ReportedCard[]
  feedback?: FeedbackItem[]
}

const FEEDBACK_KIND: Record<FeedbackItem['kind'], string> = { idea: '功能建議', bug: '問題回報', other: '其他' }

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

          {stats.feedback && <UserFeedback items={stats.feedback} reload={load} />}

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
          card={{ ...viewing, createdAt: 0 }}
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
