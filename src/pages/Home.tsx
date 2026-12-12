import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { courtOf, upcomingOf } from '../lib/selectors'
import { countdown, formatDotDate } from '../lib/utils'
import { useUnreadCount } from '../lib/unread'
import { PLAYLISTS, SPOTIFY_HOME } from '../lib/playlists'
import type { Game } from '../types'
import { PageHead, useUI } from '../components/ui'
import { FigmaCourt, FigmaScoreboard, FigmaTactics, IconArrowUpRight, IconMusic, IconPinSolid, IconRecord, IconWalkie } from '../components/Icons'

export function Home() {
  const { db } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const next = upcomingOf(db, me.id)[0]
  const unread = useUnreadCount(db, me.id)

  return (
    <div className="page">
      <PageHead
        lines={['HOOPER.', 'RALLY.']}
        label="HOOPERALLY."
        right={
          <Link to="/chats" className="walkie phone-only" aria-label={unread ? `訊息，${unread} 則未讀` : '訊息'}>
            <IconWalkie />
            {unread > 0 && <span className="walkie-badge">{unread > 9 ? '9+' : unread}</span>}
          </Link>
        }
      />

      <h2 className="home-hello">{me.displayName}，準備好上場了嗎？</h2>
      {next ? <NextGameCard game={next} hosting={next.hostId === me.id} /> : <NoGameCard />}

      <h2 className="home-title">打個球吧？</h2>
      <div className="quick-actions">
        <QuickAction to="/create" label="建立球局" icon={<FigmaCourt width={58} />} />
        <QuickAction to="/me/records" label="我的戰績" icon={<IconRecord width={44} height={34} />} />
        <QuickAction label="計分版" icon={<FigmaScoreboard width={34} height={29} />} onClick={() => toast('計分版即將推出')} />
        <QuickAction label="戰術版" icon={<FigmaTactics width={32} height={32} />} onClick={() => toast('戰術版即將推出')} />
      </div>

      <h2 className="home-title">打球怎麼能少了音樂</h2>
      <section className="music-card" aria-label="歌單">
        {PLAYLISTS.map((p) => (
          <div key={p.title} className="playlist">
            {p.cover ? (
              <img className="playlist-cover" src={p.cover} alt="" />
            ) : (
              <span className="playlist-cover playlist-cover-empty"><IconMusic width={26} height={26} /></span>
            )}
            <div className="playlist-text">
              <b>{p.title}</b>
              <span>{p.by}</span>
            </div>
            <a className="spotify-btn" href={p.url} target="_blank" rel="noreferrer">
              在 Spotify 打開 <IconArrowUpRight width={14} height={14} />
            </a>
          </div>
        ))}
        <a className="more-btn" href={SPOTIFY_HOME} target="_blank" rel="noreferrer">更多</a>
      </section>
    </div>
  )
}

function NextGameCard({ game, hosting }: { game: Game; hosting: boolean }) {
  const { db } = useStore()
  const court = courtOf(db, game)
  const left = countdown(game)
  return (
    <Link to={`/game/${game.id}`} className="next-card">
      <div className="next-card-main">
        <h3 className="next-card-title">{game.title}</h3>
        <span className="glass-chip">{hosting ? '我發起的' : '已加入'}</span>
      </div>
      <div className="next-card-count" aria-label={left.kind === 'live' ? '進行中' : `${left.n} ${left.kind === 'days' ? '天' : '小時'}後`}>
        {left.kind === 'live' ? (
          <span className="next-card-unit">進行中</span>
        ) : (
          <>
            <span className="num">{left.n}</span>
            <span className="next-card-unit">{left.kind === 'days' ? '天後' : '小時後'}</span>
          </>
        )}
      </div>
      <div className="next-card-foot">
        <span>
          {formatDotDate(game.date)}&emsp;{game.startTime} ~ {game.endTime}
        </span>
        <span className="next-card-place">
          <IconPinSolid width={12} height={17} /> {court.name}
        </span>
      </div>
    </Link>
  )
}

function NoGameCard() {
  return (
    <Link to="/explore" className="next-card next-card-empty">
      <div className="next-card-main">
        <h3 className="next-card-title">還沒有排定的球局</h3>
        <span className="glass-chip">找附近的球局 →</span>
      </div>
    </Link>
  )
}

function QuickAction({ label, icon, to, onClick }: { label: string; icon: ReactNode; to?: string; onClick?: () => void }) {
  const inner = (
    <>
      <span className="glass-circle">{icon}</span>
      <span className="quick-label">{label}</span>
    </>
  )
  return to ? (
    <Link to={to} className="quick-action">{inner}</Link>
  ) : (
    <button type="button" className="quick-action" onClick={onClick}>{inner}</button>
  )
}
