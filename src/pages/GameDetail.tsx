import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { courtOf, userOf } from '../lib/selectors'
import { formatDate, formatDotDate, INTENSITY_EN, INTENSITY_LABEL, isPast, MAX_PLAYERS, POSITION_LABEL } from '../lib/utils'
import type { Position, User } from '../types'
import { Avatar, Empty, Money, Seats, useUI } from '../components/ui'
import { IconBack, IconMapsPin, IconPinSolid } from '../components/Icons'
import { ShareChip } from '../components/ShareGame'

/** 球局資訊: one simple card (like the 確認資料 step of 建立球局). Tap the people to see who joined. */
export function GameDetail() {
  const { id } = useParams()
  const { db, joinGame, leaveGame, cancelGame } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const { confirm, toast } = useUI()
  const [roster, setRoster] = useState(false)
  const game = db.games.find((g) => g.id === id)

  const header = (
    <header className="gmap-head set-head">
      <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} aria-label="返回">
        <IconBack width={26} height={26} />
      </button>
      <h1 className="gmap-title">
        <span className="wordmark">GAME INFO.</span>
        <span className="gmap-sub">球局資訊</span>
      </h1>
    </header>
  )

  if (!game) {
    return (
      <div className="set-page">
        {header}
        <div className="page gd-body">
          <Empty>這個球局不存在或已被取消。</Empty>
        </div>
      </div>
    )
  }

  const court = courtOf(db, game)
  const host = userOf(db, game.hostId)
  const players = game.playerIds.map((p) => userOf(db, p)).filter((u): u is User => !!u)
  const isHost = game.hostId === me.id
  const joined = game.playerIds.includes(me.id)
  const full = game.playerIds.length >= game.capacity
  const limited = game.capacity < MAX_PLAYERS
  const past = isPast(game)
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

  const chatUrl = `/chat/${game.hostId}?game=${game.id}`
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
      <Link className="btn btn-primary" to={chatUrl}>聯絡發起人</Link>
    </div>
  ) : (
    <div className="btn-pair">
      <Link className="btn btn-ghost" to={chatUrl}>詢問細節</Link>
      <button className="btn btn-primary" onClick={onJoin} disabled={full}>{full ? '已額滿' : '加入球局'}</button>
    </div>
  )

  return (
    <div className="set-page">
      {header}

      <div className="page gd-body">
        <section className={'form-card summary gd-card' + (game.notes.trim() ? ' has-notes' : '')}>
          <div className="sum-facts">
            <div className="sum-row gd-people-row">
              <div>
                <h3 className="sum-label">人數限制</h3>
                <div className="sum-value">
                  {limited ? <><span className="num">{game.capacity}</span><span className="unit">人</span></> : <span className="sum-word">不限</span>}
                </div>
              </div>
              <button type="button" className="gd-people" onClick={() => setRoster(true)} aria-label={`查看已加入的 ${players.length} 位球友`}>
                <Seats game={game} />
                <span className="gd-people-count">{players.length}人已加入 ›</span>
              </button>
            </div>

            <div className="sum-row gd-fee-row">
              <div>
                <h3 className="sum-label">收取費用</h3>
                <div className="sum-value">
                  {game.fee > 0 ? <><span className="num">{game.fee}</span><span className="unit">元 / 人</span></> : <span className="sum-word">免費</span>}
                </div>
              </div>
              {game.fee > 0 && <Money amount={game.fee} />}
            </div>

            <div className="gd-intensity">
              <h3 className="sum-label">競技強度</h3>
              <span className={`intensity-tag i-${game.intensity}`}>
                <b>{INTENSITY_LABEL[game.intensity]}</b> {INTENSITY_EN[game.intensity]}
              </span>
            </div>
          </div>

          <div className="sum-ident">
            <div className="gd-share"><ShareChip game={game} /></div>
            <h2 className="sum-title">{game.title}</h2>
            <div className="sum-when">
              <span>{formatDotDate(game.date)}&emsp;{game.startTime} - {game.endTime}</span>
              <a className="sum-place gd-place" href={mapUrl} target="_blank" rel="noreferrer" aria-label={`${court.name}，在 Google 地圖開啟`}>
                <IconPinSolid /> {court.name} <IconMapsPin width={14} height={20} />
              </a>
            </div>
            {game.notes.trim() && <p className="gd-notes">{game.notes}</p>}
          </div>

          <footer className="form-card-foot">
            <span className="mini-mark" aria-hidden>HOOPERALLY.</span>
            {host && (
              <div className="gd-host">
                <span className="gd-host-label">發起人</span>
                <Link to={isHost ? '/me' : `/user/${host.id}`} className="gd-host-chip">
                  <Avatar user={host} size={40} />
                  <span>{host.displayName}</span>
                </Link>
              </div>
            )}
          </footer>
        </section>

        <div className="gd-actions">{actions}</div>
      </div>

      {roster && <RosterSheet players={players} hostId={game.hostId} meId={me.id} capacity={limited ? game.capacity : null} onClose={() => setRoster(false)} />}
    </div>
  )
}

function RosterSheet({
  players,
  hostId,
  meId,
  capacity,
  onClose,
}: {
  players: User[]
  hostId: string
  meId: string
  capacity: number | null
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const posCount = (p: Position) => players.filter((u) => u.positions.includes(p)).length

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet gd-roster" role="dialog" aria-modal="true" aria-labelledby="roster-title" onClick={(e) => e.stopPropagation()}>
        <div className="gd-roster-head">
          <h2 id="roster-title">已加入球友</h2>
          <span className="muted small">{players.length}{capacity ? ` / ${capacity}` : ''} 人</span>
        </div>
        <div className="pos-count">
          {(['G', 'F', 'C'] as Position[]).map((p) => (
            <span key={p} title={POSITION_LABEL[p]}>{p} {posCount(p)}</span>
          ))}
        </div>
        <ul className="gd-roster-list">
          {players.map((u) => (
            <li key={u.id}>
              <Link to={u.id === meId ? '/me' : `/user/${u.id}`} className="gd-roster-row" onClick={onClose}>
                <Avatar user={u} size={38} />
                <span className="grow bold">
                  {u.displayName}
                  {u.id === hostId && <span className="tag-host">發起人</span>}
                  {u.id === meId && u.id !== hostId && <span className="tag-host">你</span>}
                </span>
                <span className="muted small">{u.positions.join(' / ')}</span>
              </Link>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>關閉</button>
      </div>
    </div>
  )
}
