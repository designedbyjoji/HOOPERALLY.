import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { courtOf, statsOf, userOf } from '../lib/selectors'
import { distanceKm, formatDate, formatKm, INTENSITY_HINT, isPast, POSITION_LABEL } from '../lib/utils'
import type { Position, User } from '../types'
import { Avatar, CountBadge, CourtArt, Empty, FeeText, IntensityBadge, TopBar, useUI } from '../components/ui'
import { IconCalendar, IconPin } from '../components/Icons'

export function GameDetail() {
  const { id } = useParams()
  const { db, location, joinGame, leaveGame, cancelGame } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const { confirm, toast } = useUI()
  const game = db.games.find((g) => g.id === id)

  if (!game) {
    return (
      <div className="screen">
        <TopBar title="球局" />
        <Empty>這個球局不存在或已被取消。</Empty>
      </div>
    )
  }

  const court = courtOf(db, game)
  const host = userOf(db, game.hostId)
  const hostStats = host ? statsOf(db, host.id) : null
  const players = game.playerIds.map((p) => userOf(db, p)).filter((u): u is User => !!u)
  const isHost = game.hostId === me.id
  const joined = game.playerIds.includes(me.id)
  const full = game.playerIds.length >= game.capacity
  const past = isPast(game)
  const posCount = (p: Position) => players.filter((u) => u.positions.includes(p)).length
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(court.name + ' ' + court.address)}`

  const onJoin = async () => {
    const ok = await confirm({
      title: '確定加入這場球局？',
      message: `${formatDate(game.date)} ${game.startTime}–${game.endTime}・${court.name}${game.fee > 0 ? `\n費用 $${game.fee} / 人，請於現場與發起人結算。` : ''}`,
      confirmText: '加入球局',
    })
    if (!ok) return
    const r = await joinGame(game.id)
    toast(r.ok ? '已加入球局！' : r.error)
  }

  const onLeave = async () => {
    const ok = await confirm({ title: '確定要退出這場球局？', message: '退出後名額會釋出給其他球友。', confirmText: '退出', danger: true })
    if (!ok) return
    const r = await leaveGame(game.id)
    toast(r.ok ? '已退出球局' : r.error)
  }

  const onCancel = async () => {
    const ok = await confirm({
      title: '確定要取消這場球局？',
      message: players.length > 1 ? `已有 ${players.length - 1} 位球友報名，取消後無法復原。` : '取消後無法復原。',
      confirmText: '取消球局',
      cancelText: '保留',
      danger: true,
    })
    if (!ok) return
    const r = await cancelGame(game.id)
    if (!r.ok) return toast(r.error)
    toast('球局已取消')
    nav('/', { replace: true })
  }

  const actions = past ? (
      <button className="btn btn-ghost btn-block" disabled>球局已結束</button>
    ) : isHost ? (
      <div className="btn-pair">
        <button className="btn btn-ghost" onClick={onCancel}>取消球局</button>
        <Link className="btn btn-primary" to={`/game/${game.id}/edit`}>編輯球局</Link>
      </div>
    ) : joined ? (
      <div className="btn-pair">
        <button className="btn btn-ghost" onClick={onLeave}>退出球局</button>
        <Link className="btn btn-primary" to={`/chat/${game.hostId}?game=${game.id}`}>聯絡發起人</Link>
      </div>
    ) : (
      <div className="btn-pair">
        <Link className="btn btn-ghost" to={`/chat/${game.hostId}?game=${game.id}`}>詢問細節</Link>
        <button className="btn btn-primary" onClick={onJoin} disabled={full}>{full ? '已額滿' : '加入球局'}</button>
      </div>
    )

  return (
    <div className="screen with-actions wide detail-screen">
      <div className="detail-hero">
        <CourtArt court={court} height={220} />
        <div className="detail-hero-bar">
          <TopBar transparent />
        </div>
      </div>

      <div className="detail-layout">
      <div className="detail-body">
        <h1 className="detail-title">{game.title}</h1>

        {host && (
          <div className="host-row">
            <Avatar user={host} size={44} />
            <div className="grow">
              <div className="muted small">發起人</div>
              <div className="bold">{host.displayName}{isHost && <span className="tag-host">你</span>}</div>
              {hostStats && (
                <div className="muted small">
                  {hostStats.games} 場球局 · {hostStats.wins}勝{hostStats.losses}敗
                </div>
              )}
            </div>
            {!isHost && (
              <Link to={`/user/${host.id}`} className="btn btn-small btn-accent">檢視</Link>
            )}
          </div>
        )}

        <div className="info-card">
          <div className="info-label"><IconCalendar width={15} height={15} /> 時間</div>
          <div className="info-value">{formatDate(game.date)} {game.startTime}–{game.endTime}</div>
        </div>

        <a className="info-card info-link" href={mapUrl} target="_blank" rel="noreferrer">
          <div className="info-label"><IconPin width={15} height={15} /> 地點 <span className="muted">· 距離 {formatKm(distanceKm(location, court))}</span></div>
          <div className="info-value">{court.name}</div>
          <div className="muted small">{court.address} · 在地圖開啟 ↗</div>
        </a>

        <div className="grid-2">
          <div className="info-card">
            <div className="info-label">競技強度</div>
            <IntensityBadge level={game.intensity} />
            <div className="muted small mt-4">{INTENSITY_HINT[game.intensity]}</div>
          </div>
          <div className="info-card">
            <div className="info-label">當前報隊人數</div>
            <CountBadge game={game} />
            <div className="pos-count">
              {(['G', 'F', 'C'] as Position[]).map((p) => (
                <span key={p} title={POSITION_LABEL[p]}>{p} {posCount(p)}</span>
              ))}
            </div>
          </div>
        </div>

        <div className="info-card desktop-hidden">
          <div className="info-label">費用</div>
          <div className="fee-big"><FeeText fee={game.fee} /></div>
          {game.fee > 0 && <div className="muted small">平台僅提供費用資訊，不經手金流，請於現場與發起人結算。</div>}
        </div>

        <div className="info-card">
          <div className="info-label">已報名球友</div>
          <div className="player-list">
            {players.map((u) => (
              <Link key={u.id} to={u.id === me.id ? '/me' : `/user/${u.id}`} className="player-chip">
                <Avatar user={u} size={34} />
                <span>{u.displayName}</span>
                <span className="muted small">{u.positions.join('/')}</span>
              </Link>
            ))}
          </div>
        </div>

        {game.notes.trim() && (
          <div className="info-card">
            <div className="info-label">其他說明事項</div>
            <p className="notes">{game.notes}</p>
          </div>
        )}
      </div>

      <aside className="detail-aside">
        <div className="aside-card">
          <div className="info-label">費用</div>
          <div className="fee-big"><FeeText fee={game.fee} /></div>
          <div className="row gap-8"><IntensityBadge level={game.intensity} /><CountBadge game={game} /></div>
          {game.fee > 0 && <div className="muted small">平台不經手金流，請於現場與發起人結算。</div>}
          <div className="aside-actions">{actions}</div>
        </div>
      </aside>
      </div>

      <div className="action-bar">
        {actions}
      </div>
    </div>
  )
}
