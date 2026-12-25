import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../lib/store'
import { courtOf } from '../lib/selectors'
import { courtArea } from '../lib/courts'
import { countdown, formatDotDate, isPast } from '../lib/utils'
import type { Game } from '../types'
import { IconPinSolid } from './Icons'
import { PrivateTag } from './ui'

/**
 * Dark game card used on Home and 我的戰績: title, a glass chip, date and place, and something big
 * on the right (a countdown, or W / L). The whole card opens the game; `side` may hold buttons.
 */
export function GameTicket({
  game,
  chip,
  side,
  tags,
  className = '',
}: {
  game: Game
  chip: string
  side?: ReactNode
  /** Extra labels next to the chip (e.g. intensity). */
  tags?: ReactNode
  className?: string
}) {
  const { db } = useStore()
  const court = courtOf(db, game)
  // the district, or the court's name when the address doesn't start with one
  const area = courtArea(court) === court.address ? court.name : courtArea(court)
  return (
    <article className={'ticket ' + className}>
      <div className="ticket-main">
        <h3 className="ticket-title">
          <Link to={`/game/${game.id}`} className="ticket-link">{game.title}</Link>
        </h3>
        <div className="ticket-tags">
          <span className="glass-chip">{chip}</span>
          {game.isPrivate && <PrivateTag />}
          {tags}
        </div>
      </div>
      {side && <div className="ticket-side">{side}</div>}
      <div className="ticket-foot">
        <span className="ticket-when">
          {formatDotDate(game.date)}&emsp;{game.startTime} ~ {game.endTime}
        </span>
        <span className="ticket-place">
          <IconPinSolid width={12} height={17} />
          {/* phones show the district (永和區, 新北市) to save room; wider screens the court's name */}
          <span className="ticket-place-name tp-wide">{court.name}</span>
          <span className="ticket-place-name tp-phone">{area}</span>
        </span>
      </div>
    </article>
  )
}

/** "2 天後" / "3 小時後" / "進行中" / "已結束", for the right side of a ticket. */
export function Countdown({ game }: { game: Game }) {
  // over (e.g. an old game shared in a chat): no "進行中" and no spinning stroke
  if (isPast(game)) return <span className="ticket-unit ticket-ended">已結束</span>
  const left = countdown(game)
  // .ticket-live also gives the whole card its spinning colour stroke (index.css)
  if (left.kind === 'live') return <span className="ticket-unit ticket-live">進行中</span>
  const unit = left.kind === 'days' ? '天後' : '小時後'
  return (
    <span className="ticket-count" aria-label={`${left.n} ${unit}`}>
      <span className="num">{left.n}</span>
      <span className="ticket-unit">{unit}</span>
    </span>
  )
}
