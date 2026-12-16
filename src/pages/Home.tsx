import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { upcomingOf } from '../lib/selectors'
import { useUnreadCount } from '../lib/unread'
import { gameChip } from '../lib/utils'
import { MUSIC_SERVICE } from '../lib/playlists'
import { PageHead, useUI } from '../components/ui'
import { Countdown, GameTicket } from '../components/GameTicket'
import wordmarkSvg from '../assets/HOOPERALLY..svg'
import courtImg from '../assets/court.webp'
import dbjSvg from '../assets/DBJ.svg'
import battleLaImg from '../assets/Battle LA.png'
import { FigmaCourt, FigmaScoreboard, FigmaTactics, IconArrowUpRight, IconMusic, IconPlayerCard, IconRecord, IconStats, IconTeamSplit, IconVideoCam, IconWalkie } from '../components/Icons'

/** Tournaments promoted on Home: each card links straight out to the tournament's own site. */
const EVENTS = [
  {
    title: '2026 臺大文學院籃球邀請賽',
    name: 'Battle LA.',
    tagline: ['ONE CUP,', 'ONE CHAMP.'],
    image: battleLaImg,
    url: 'https://ntuclacup.ntulissa.com',
  },
]

export function Home() {
  const { db } = useStore()
  const me = useMe()
  const next = upcomingOf(db, me.id)[0]
  const unread = useUnreadCount(db, me.id)
  const { toast } = useUI()
  // the other new tools have no page yet
  const soon = () => toast('即將推出，敬請期待')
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
        <QuickAction label="賽事錄影" icon={<IconVideoCam width={40} height={31} />} to="/gamecam" />
        <QuickAction label="分隊器" icon={<IconTeamSplit width={36} height={33} />} onClick={soon} />
        <QuickAction label="球員卡生成器" icon={<IconPlayerCard width={27} height={37} />} onClick={soon} />
        <QuickAction label="數據記錄" icon={<IconStats width={32} height={32} />} onClick={soon} />
      </div>

      <h2 className="home-title">關於 HOOPERALLY. 球聚</h2>
      <Link to="/about" className="about-card" aria-label="關於 HOOPERALLY. 球聚" style={{ '--about-court': `url("${courtImg}")` } as CSSProperties}>
        <img className="about-wordmark" src={wordmarkSvg} alt="" />
        <img className="about-court" src={courtImg} alt="" />
        <img className="about-credit" src={dbjSvg} alt="" />
      </Link>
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

      <h2 className="home-title">打個比賽？</h2>
      {EVENTS.map((e) => (
        <a key={e.url} className="event-card" href={e.url} target="_blank" rel="noreferrer" style={{ backgroundImage: `url("${e.image}")` }}>
          <div className="ev-top">
            <h3 className="ev-title">{e.title}</h3>
            <span className="ev-name">{e.name}</span>
          </div>
          <div className="mc-foot">
            <p className="mc-tagline">{e.tagline[0]}<br />{e.tagline[1]}</p>
            <span className="more-btn">了解更多</span>
          </div>
        </a>
      ))}
      </div>
      </div>

      <footer className="home-footer">
        <div className="hf-marks">
          <img className="hf-wordmark" src={wordmarkSvg} alt="HOOPERALLY." />
          <span className="hf-divider" aria-hidden />
          <img className="hf-credit" src={dbjSvg} alt="Designed by Joji Co., Ltd presents" />
        </div>
        <p className="hf-copy">© 2026 Designed by Joji Co., Ltd. All Rights Reserved.</p>
      </footer>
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
