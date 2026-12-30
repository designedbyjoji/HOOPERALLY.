import { Link } from 'react-router-dom'
import type { Court, Game, User } from '../types'
import { formatDotDate, INTENSITY_EN, INTENSITY_LABEL, MAX_PLAYERS } from '../lib/utils'
import { Avatar, Money, PrivateTag, Seats } from './ui'
import { IconMapsPin, IconPinSolid } from './Icons'
import { Ball, hostRating } from './RatingPrompts'

export type CardHost = Pick<User, 'id' | 'displayName' | 'avatarHue'> & { avatarUrl?: string; stats?: User['stats'] }

/**
 * The 球局資訊 card: seats, fee, intensity, title, when / where, host. Shared by the signed-in page and
 * the public one (a shared link opened without an account).
 * `onPeople`: tapping the seats opens the roster (signed in only). `hostTo`: where the host chip links.
 */
export function GameInfoCard({
  game,
  court,
  host,
  joined,
  onPeople,
  hostTo,
}: {
  game: Game
  court: Court
  host: CardHost | null
  joined: number
  onPeople?: () => void
  hostTo?: string
}) {
  const limited = game.capacity < MAX_PLAYERS
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(court.name + ' ' + court.address)}`
  const seats = (
    <>
      <Seats game={game} />
      <span className="gd-people-count">{joined}人已加入{onPeople ? ' ›' : ''}</span>
    </>
  )
  // 球局評分: the host's average from their players, once there are 3
  const rating = hostRating(host)
  const hostChip = host && (
    <>
      <Avatar user={host as User} size={40} />
      <span>{host.displayName}</span>
      {rating && (
        <em className="host-rating" aria-label={`球局評分 ${rating}`}>
          <i aria-hidden><Ball on /></i>
          {rating}
        </em>
      )}
    </>
  )

  return (
    <section className={'form-card summary gd-card' + (game.notes.trim() ? ' has-notes' : '')}>
      <div className="sum-facts">
        <div className="sum-row gd-people-row">
          <div>
            <h3 className="sum-label">人數限制</h3>
            <div className="sum-value">
              {limited ? <><span className="num">{game.capacity}</span><span className="unit">人</span></> : <span className="sum-word">不限</span>}
            </div>
          </div>
          {onPeople ? (
            <button type="button" className="gd-people" onClick={onPeople} aria-label={`查看已加入的 ${joined} 位球友`}>
              {seats}
            </button>
          ) : (
            <div className="gd-people gd-people-static">{seats}</div>
          )}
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
          {game.isPrivate && <PrivateTag className="gd-private" />}
        </div>
      </div>

      <div className="sum-ident">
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
            {hostTo ? <Link to={hostTo} className="gd-host-chip">{hostChip}</Link> : <span className="gd-host-chip">{hostChip}</span>}
          </div>
        )}
      </footer>
    </section>
  )
}
