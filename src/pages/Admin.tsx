import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMe } from '../lib/store'
import { isAdmin } from '../lib/admin'
import { PageHead } from '../components/ui'

interface Totals {
  users: number
  google: number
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
  provider: 'google' | 'line'
  avatar: string | null
  complete: boolean
  createdAt: string
  hosted: number
  joined: number
}

interface Stats {
  totals: Totals
  daily: { day: string; n: number }[]
  users: AdminUser[]
}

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
    fetch('/api/admin', { credentials: 'same-origin' })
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
            <Tile label="完成球員卡" value={stats.totals.complete} />
            <Tile label="球局" value={stats.totals.games} />
            <Tile label="報名人次" value={stats.totals.joins} />
            <Tile label="訊息" value={stats.totals.messages} />
            <Tile label="好友關係" value={stats.totals.friendships} />
            <Tile label="開啟推播裝置" value={stats.totals.push} />
          </div>

          <SignupChart daily={stats.daily} />

          <section>
            <h2 className="admin-title">用戶列表 <small>新到舊</small></h2>
            <div className="admin-users">
              {stats.users.map((u) => (
                <Link key={u.id} to={`/user/${u.id}`} className="admin-user">
                  {u.avatar ? <img src={u.avatar} alt="" /> : <i>{u.name.slice(0, 1)}</i>}
                  <div className="admin-user-main">
                    <b>{u.name}</b>
                    <span>
                      @{u.handle} · {u.provider === 'line' ? 'LINE' : 'Google'}
                      {!u.complete && ' · 未完成球員卡'}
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
