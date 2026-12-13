import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { upcomingOf } from '../lib/selectors'
import { useUnreadCount } from '../lib/unread'
import { gameChip } from '../lib/utils'
import { MUSIC_SERVICE } from '../lib/playlists'
import { PageHead } from '../components/ui'
import { Countdown, GameTicket } from '../components/GameTicket'
import { FigmaCourt, FigmaScoreboard, FigmaTactics, IconArrowUpRight, IconMusic, IconRecord, IconWalkie } from '../components/Icons'

export function Home() {
  const { db } = useStore()
  const me = useMe()
  const next = upcomingOf(db, me.id)[0]
  const unread = useUnreadCount(db, me.id)
  // The user's own 球局歌單 (default first, from the server's order); the built-in examples until they add one.
  // Home shows only the default 球局歌單; the rest live on /me/playlists.
  const playlist = db.playlists.find((p) => p.isDefault)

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

      <div className="home-layout">
      <div className="home-col">
      <h2 className="home-hello">{me.displayName}，準備好上場了嗎？</h2>
      {next ? <GameTicket game={next} chip={gameChip(next)} side={<Countdown game={next} />} /> : <NoGameCard />}

      <h2 className="home-title">打個球吧？</h2>
      <div className="quick-actions">
        <QuickAction to="/create" label="建立球局" icon={<FigmaCourt width={58} />} />
        <QuickAction to="/me/records" label="我的戰績" icon={<IconRecord width={44} height={34} />} />
        <QuickAction label="計分版" icon={<FigmaScoreboard width={34} height={29} />} to="/scoreboard" />
        <QuickAction label="戰術版" icon={<FigmaTactics width={32} height={32} />} to="/clipboard" />
      </div>
      </div>

      <div className="home-aside">
      <h2 className="home-title">打球怎麼能少了音樂</h2>
      <section className="music-card" aria-label="預設歌單">
        <div className="mc-top">
          {playlist?.coverUrl ? (
            <img className="mc-cover" src={playlist.coverUrl} alt="" />
          ) : (
            <span className="mc-cover mc-cover-empty"><IconMusic width={44} height={44} /></span>
          )}
          <div className="mc-info">
            {playlist ? (
              <>
                <b className="mc-title">{playlist.title}</b>
                <span className="mc-sub">預設歌單</span>
                <a className={'spotify-btn mc-btn ' + MUSIC_SERVICE[playlist.service].className} href={playlist.url} target="_blank" rel="noreferrer">
                  在 {MUSIC_SERVICE[playlist.service].name} 打開 <IconArrowUpRight width={14} height={14} />
                </a>
              </>
            ) : (
              <>
                <b className="mc-title">還沒有歌單</b>
                <span className="mc-sub">貼上 Spotify、Apple Music 或 YouTube Music 的歌單連結</span>
                <Link className="spotify-btn mc-btn" to="/me/playlists">
                  新增歌單 <IconArrowUpRight width={14} height={14} />
                </Link>
              </>
            )}
          </div>
        </div>
        <div className="mc-foot">
          <p className="mc-tagline" aria-label="Your game, your beat.">YOUR GAME,<br />YOUR BEAT.</p>
          {playlist && <Link className="more-btn" to="/me/playlists">更多</Link>}
        </div>
      </section>
      </div>
      </div>
    </div>
  )
}

function NoGameCard() {
  return (
    <Link to="/explore" className="ticket ticket-empty">
      <div className="ticket-main">
        <h3 className="ticket-title">還沒有排定的球局</h3>
        <span className="glass-chip">找周邊的球局 →</span>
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
