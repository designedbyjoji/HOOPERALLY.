import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { friendsOf, friendStatus, gamesOf, incomingRequests, recruitingHostedBy, statsOf, userOf } from '../lib/selectors'
import { gameStart, GENDER_LABEL, INTENSITY_LABEL, isPast } from '../lib/utils'
import type { Gender, Intensity, Position, Result, User } from '../types'
import { Avatar, Empty, GameRow, TopBar, useUI } from '../components/ui'
import { IconCheck, IconGear, IconLock, IconSearch, IconUserPlus } from '../components/Icons'

/* ---------- shared pieces ---------- */

function ProfileHeader({ user, children }: { user: User; children?: ReactNode }) {
  return (
    <div className="profile-head">
      <Avatar user={user} size={96} ring />
      <h1>{user.displayName}</h1>
      <div className="muted small">@{user.handle}</div>
      {children}
    </div>
  )
}

function Tile({ label, value, to }: { label: string; value: ReactNode; to?: string }) {
  return to ? (
    <Link to={to} className="stat-tile"><span>{label}</span><b>{value}</b></Link>
  ) : (
    <div className="stat-tile"><span>{label}</span><b>{value}</b></div>
  )
}

function StatTiles({ user, linkable }: { user: User; linkable: boolean }) {
  const { db } = useStore()
  const s = statsOf(db, user.id)
  return (
    <div className="stat-tiles">
      <Tile label="好友" value={s.friends} to={linkable ? '/me/friends' : undefined} />
      <Tile label="總約球局" value={s.games} to={linkable ? '/me/records' : undefined} />
      <Tile label="勝場 / 敗場" value={`${s.wins} / ${s.losses}`} to={linkable ? '/me/records' : undefined} />
    </div>
  )
}

function BasicInfo({ user, hidden }: { user: User; hidden: boolean }) {
  const rows: [string, string][] = [
    ['身高', `${user.height} cm`],
    ['體重', `${user.weight} kg`],
    ['位置', user.positions.join(' / ')],
    ['運動強度', INTENSITY_LABEL[user.intensity].replace('強度', '')],
    ['性別', GENDER_LABEL[user.gender]],
  ]
  return (
    <div className={'info-table' + (hidden ? ' is-hidden' : '')}>
      <div className="info-table-title">基本資料</div>
      {hidden ? (
        <div className="hidden-note"><IconLock width={16} height={16} /> 已隱藏基本資料</div>
      ) : (
        rows.map(([k, v]) => (
          <div className="info-tr" key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))
      )}
    </div>
  )
}

/* ---------- my profile ---------- */

export function MyProfile() {
  const { logout, updateMe } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const { confirm, toast } = useUI()

  const onLogout = async () => {
    if (await confirm({ title: '確定要登出？', confirmText: '登出', danger: true })) {
      await logout()
      nav('/login', { replace: true })
    }
  }

  const providerLabel = { line: 'LINE', google: 'Google' }[me.provider]

  return (
    <div className="screen with-nav wide">
      <TopBar back={false} right={<Link to="/me/edit" className="icon-btn" aria-label="設定"><IconGear /></Link>} />
      <div className="profile-layout">
      <div className="profile-col">
      <ProfileHeader user={me}>
        <span className={'provider-chip provider-' + me.provider}>已透過 {providerLabel} 登入</span>
      </ProfileHeader>
      <StatTiles user={me} linkable />
      </div>
      <div className="profile-col">
      <BasicInfo user={me} hidden={false} />
      <div className="toggle-row">
        <div>
          <div>顯示基本資料</div>
          <div className="muted small">關閉後，其他球友看不到你的身高、體重等資訊</div>
        </div>
        <button role="switch" aria-checked={me.showBasicInfo} aria-label="顯示基本資料" className={'switch ' + (me.showBasicInfo ? 'on' : '')}
          onClick={async () => {
            const r = await updateMe({ showBasicInfo: !me.showBasicInfo })
            if (!r.ok) toast(r.error)
          }}>
          <i />
        </button>
      </div>
      <button className="btn btn-ghost btn-block danger-text" onClick={onLogout}>登出</button>
      </div>
      </div>
    </div>
  )
}

export function EditProfile() {
  const { updateMe } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const { toast, confirm } = useUI()
  const initial = {
    displayName: me.displayName,
    handle: me.handle,
    height: String(me.height),
    weight: String(me.weight),
    positions: me.positions,
    intensity: me.intensity,
    gender: me.gender,
    avatarHue: me.avatarHue,
  }
  const [f, setF] = useState(initial)
  const [error, setError] = useState('')
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }))
  const dirty = JSON.stringify(f) !== JSON.stringify(initial)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const height = Number(f.height)
    const weight = Number(f.weight)
    if (!f.displayName.trim()) return setError('請輸入名稱')
    if (!/^[a-zA-Z0-9_.]{3,20}$/.test(f.handle)) return setError('用戶帳號需為 3–20 個英數字、底線或點')
    if (!(height >= 120 && height <= 230)) return setError('請輸入 120–230 之間的身高')
    if (!(weight >= 30 && weight <= 200)) return setError('請輸入 30–200 之間的體重')
    if (f.positions.length === 0) return setError('請至少選擇一個位置')
    const r = await updateMe({ ...f, displayName: f.displayName.trim(), handle: f.handle.trim(), height, weight })
    if (!r.ok) return setError(r.error)
    toast('已儲存變更')
    nav('/me', { replace: true })
  }

  const onCancel = async () => {
    if (!dirty || (await confirm({ title: '放棄這次的修改？', confirmText: '放棄', cancelText: '繼續編輯', danger: true }))) nav(-1)
  }

  return (
    <div className="screen narrow">
      <TopBar title="編輯個人檔案" />
      <form className="stack" onSubmit={submit}>
        <div className="profile-head">
          <Avatar user={{ ...me, avatarHue: f.avatarHue, displayName: f.displayName || me.displayName }} size={84} ring />
          {me.avatarUrl ? (
            <span className="muted small">大頭貼與 {me.provider === 'line' ? 'LINE' : 'Google'} 同步</span>
          ) : (
            <button type="button" className="link-btn" onClick={() => set('avatarHue', Math.floor(Math.random() * 360))}>更換頭像顏色</button>
          )}
        </div>
        <label className="field"><span>名稱</span><input value={f.displayName} maxLength={20} onChange={(e) => set('displayName', e.target.value)} /></label>
        <label className="field"><span>用戶帳號</span><input value={f.handle} autoCapitalize="off" onChange={(e) => set('handle', e.target.value)} /></label>
        <div className="grid-2">
          <label className="field"><span>身高 (cm)</span><input inputMode="numeric" value={f.height} onChange={(e) => set('height', e.target.value.replace(/\D/g, ''))} /></label>
          <label className="field"><span>體重 (kg)</span><input inputMode="numeric" value={f.weight} onChange={(e) => set('weight', e.target.value.replace(/\D/g, ''))} /></label>
        </div>
        <fieldset className="field">
          <legend>位置（可複選）</legend>
          <div className="seg">
            {(['G', 'F', 'C'] as Position[]).map((p) => {
              const on = f.positions.includes(p)
              return (
                <button type="button" key={p} className={on ? 'on' : ''} aria-pressed={on}
                  onClick={() => set('positions', on ? f.positions.filter((x) => x !== p) : [...f.positions, p])}>{p}</button>
              )
            })}
          </div>
        </fieldset>
        <fieldset className="field">
          <legend>運動強度</legend>
          <div className="seg">
            {(['high', 'mid', 'low'] as Intensity[]).map((i) => (
              <button type="button" key={i} className={f.intensity === i ? 'on' : ''} aria-pressed={f.intensity === i} onClick={() => set('intensity', i)}>{INTENSITY_LABEL[i]}</button>
            ))}
          </div>
        </fieldset>
        <fieldset className="field">
          <legend>性別</legend>
          <div className="seg">
            {(['male', 'female', 'other'] as Gender[]).map((g) => (
              <button type="button" key={g} className={f.gender === g ? 'on' : ''} aria-pressed={f.gender === g} onClick={() => set('gender', g)}>{GENDER_LABEL[g]}</button>
            ))}
          </div>
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>取消</button>
          <button type="submit" className="btn btn-primary">儲存變更</button>
        </div>
      </form>
    </div>
  )
}

/* ---------- friends ---------- */

export function Friends() {
  const { db, acceptFriend } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const [q, setQ] = useState('')
  const friends = friendsOf(db, me.id)
  const requests = incomingRequests(db, me.id)
  const match = (u: User) => !q || u.displayName.toLowerCase().includes(q.toLowerCase()) || u.handle.toLowerCase().includes(q.toLowerCase())
  // People not yet connected, so the list can also be used to discover players.
  const others = q ? db.users.filter((u) => u.id !== me.id && friendStatus(db, me.id, u.id) === 'none' && match(u)) : []

  return (
    <div className="screen narrow">
      <TopBar title={<>好友<div className="muted small">{friends.length} 位</div></>} />
      <label className="search">
        <IconSearch width={16} height={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜尋名稱或帳號" aria-label="搜尋好友" />
      </label>

      {requests.length > 0 && (
        <section className="section">
          <h2 className="section-title">好友邀請</h2>
          {requests.map((u) => (
            <div className="person-row" key={u.id}>
              <Link to={`/user/${u.id}`} className="person-main"><Avatar user={u} size={42} /><div><b>{u.displayName}</b><div className="muted small">@{u.handle}</div></div></Link>
              <button className="btn btn-small btn-primary" onClick={async () => {
                const r = await acceptFriend(u.id)
                if (!r.ok) toast(r.error)
              }}>接受</button>
            </div>
          ))}
        </section>
      )}

      <section className="section">
        {friends.filter(match).length === 0 ? (
          <Empty>{q ? '沒有符合的好友' : '還沒有好友，參加球局認識新球友吧！'}</Empty>
        ) : (
          friends.filter(match).map((u) => (
            <div className="person-row" key={u.id}>
              <Link to={`/user/${u.id}`} className="person-main"><Avatar user={u} size={42} /><div><b>{u.displayName}</b><div className="muted small">@{u.handle}</div></div></Link>
              <Link to={`/chat/${u.id}`} className="btn btn-small btn-ghost">私訊</Link>
            </div>
          ))
        )}
      </section>

      {others.length > 0 && (
        <section className="section">
          <h2 className="section-title">其他球友</h2>
          {others.map((u) => (
            <div className="person-row" key={u.id}>
              <Link to={`/user/${u.id}`} className="person-main"><Avatar user={u} size={42} /><div><b>{u.displayName}</b><div className="muted small">@{u.handle}</div></div></Link>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}

/* ---------- game records ---------- */

export function Records() {
  const { db, setResult } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const [q, setQ] = useState('')
  const all = gamesOf(db, me.id)
    .filter((g) => !q || g.title.includes(q) || db.courts.find((c) => c.id === g.courtId)?.name.includes(q))
    .sort((a, b) => gameStart(b).getTime() - gameStart(a).getTime())
  const resultOf = (gameId: string) => db.results.find((r) => r.userId === me.id && r.gameId === gameId)?.result

  const toggle = async (gameId: string, r: Result) => {
    const res = await setResult(gameId, resultOf(gameId) === r ? null : r)
    if (!res.ok) toast(res.error)
  }

  return (
    <div className="screen narrow">
      <TopBar title={<>球局紀錄<div className="muted small">{gamesOf(db, me.id).length} 場</div></>} />
      <label className="search">
        <IconSearch width={16} height={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜尋球局或球場" aria-label="搜尋球局紀錄" />
      </label>
      <p className="muted small">勝敗採自主回報：球局結束後點選「勝」或「敗」記錄結果。</p>
      <div className="stack-8">
        {all.length === 0 && <Empty>還沒有球局紀錄。</Empty>}
        {all.map((g) => {
          const res = resultOf(g.id)
          const past = isPast(g)
          return (
            <div key={g.id} className="record-item">
              <GameRow game={g}>
                {!past && <span className="tag-host">即將到來</span>}
              </GameRow>
              {past && (
                <div className="wl" role="group" aria-label={`${g.title} 勝敗`}>
                  <button className={'wl-btn win ' + (res === 'win' ? 'on' : '')} aria-pressed={res === 'win'} onClick={() => toggle(g.id, 'win')}>
                    {res === 'win' && <IconCheck width={14} height={14} />} 勝
                  </button>
                  <button className={'wl-btn loss ' + (res === 'loss' ? 'on' : '')} aria-pressed={res === 'loss'} onClick={() => toggle(g.id, 'loss')}>
                    {res === 'loss' && <IconCheck width={14} height={14} />} 敗
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ---------- other player's profile ---------- */

export function UserProfile() {
  const { id } = useParams()
  const { db, sendFriendRequest, acceptFriend, removeFriend, sendMessage } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const { confirm, toast } = useUI()
  const [inviting, setInviting] = useState(false)
  const user = id ? userOf(db, id) : undefined

  if (!user) return <div className="screen"><TopBar /><Empty>找不到這位球友。</Empty></div>
  if (user.id === me.id) return <Navigate to="/me" replace />

  const status = friendStatus(db, me.id, user.id)
  const recruiting = recruitingHostedBy(db, me.id).filter((g) => !g.playerIds.includes(user.id))

  const onFriend = async () => {
    if (status === 'none') {
      const r = await sendFriendRequest(user.id)
      toast(r.ok ? '已送出好友邀請' : r.error)
    } else if (status === 'incoming') {
      const r = await acceptFriend(user.id)
      toast(r.ok ? '你們已成為好友' : r.error)
    } else if (status === 'friends') {
      if (await confirm({ title: `將 ${user.displayName} 從好友移除？`, confirmText: '移除', danger: true })) {
        const r = await removeFriend(user.id)
        if (!r.ok) toast(r.error)
      }
    }
  }

  const onInvite = () => {
    if (recruiting.length === 0) {
      toast('你目前沒有正在招募中的球局')
      return
    }
    setInviting(true)
  }

  const invite = async (gameId: string) => {
    const r = await sendMessage(user.id, { kind: 'game', text: '', gameId })
    if (!r.ok) return toast(r.error)
    nav(`/chat/${user.id}`)
  }

  const friendBtn = {
    none: { label: '加入好友', cls: 'btn-outline', icon: <IconUserPlus width={16} height={16} /> },
    outgoing: { label: '已送出邀請', cls: 'btn-outline', icon: null },
    incoming: { label: '接受邀請', cls: 'btn-primary', icon: null },
    friends: { label: '好友', cls: 'btn-inverse', icon: <IconCheck width={16} height={16} /> },
  }[status]

  return (
    <div className="screen wide">
      <TopBar right={<Link to={`/chat/${user.id}`} className="btn btn-small btn-ghost">私訊</Link>} />
      <div className="profile-layout">
      <div className="profile-col">
      <ProfileHeader user={user} />
      <StatTiles user={user} linkable={false} />
      </div>
      <div className="profile-col">
      <div className="btn-pair">
        <button className={'btn ' + friendBtn.cls} onClick={onFriend} disabled={status === 'outgoing'}>
          {friendBtn.icon} {friendBtn.label}
        </button>
        <button className="btn btn-outline" onClick={onInvite}>
          <IconUserPlus width={16} height={16} /> 邀請
        </button>
      </div>
      <BasicInfo user={user} hidden={!user.showBasicInfo} />
      </div>
      </div>

      {inviting && (
        <div className="sheet-backdrop" onClick={() => setInviting(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="inv-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="inv-title">邀請 {user.displayName} 加入</h2>
            <div className="stack-8">
              {recruiting.map((g) => (
                <button key={g.id} className="sheet-option" onClick={() => invite(g.id)}>
                  <b>{g.title}</b>
                  <span className="muted small">{g.date} {g.startTime} · {g.playerIds.length}/{g.capacity} 人</span>
                </button>
              ))}
            </div>
            <button className="btn btn-ghost btn-block" onClick={() => setInviting(false)}>取消</button>
          </div>
        </div>
      )}
    </div>
  )
}
