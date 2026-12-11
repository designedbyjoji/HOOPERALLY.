import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { PRESET_LOCATIONS, useMe, useStore } from '../lib/store'
import { courtOf, statsOf, upcomingOf } from '../lib/selectors'
import { distanceKm, gameStart, INTENSITY_LABEL, isPast } from '../lib/utils'
import type { Intensity } from '../types'
import { Avatar, Empty, GameCard, GameRow, Logo, useUI } from '../components/ui'
import { GamesMap } from '../components/GamesMap'
import { IconChat, IconLocate, IconPin } from '../components/Icons'

type IntensityFilter = Intensity | 'all'

export function Home() {
  const { db, location, setLocation } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const stats = statsOf(db, me.id)
  const upcoming = upcomingOf(db, me.id)
  const [pickLoc, setPickLoc] = useState(false)
  const [intensity, setIntensity] = useState<IntensityFilter>('all')
  const [freeOnly, setFreeOnly] = useState(false)
  const [openOnly, setOpenOnly] = useState(true)
  const [view, setView] = useState<'list' | 'map'>(() => (sessionStorage.getItem('hooperally.view') === 'map' ? 'map' : 'list'))
  const pickView = (v: 'list' | 'map') => {
    sessionStorage.setItem('hooperally.view', v)
    setView(v)
  }

  const nearby = useMemo(
    () =>
      db.games
        .filter((g) => !isPast(g) && !g.playerIds.includes(me.id))
        .filter((g) => intensity === 'all' || g.intensity === intensity)
        .filter((g) => !freeOnly || g.fee === 0)
        .filter((g) => !openOnly || g.playerIds.length < g.capacity)
        .map((g) => ({ g, d: distanceKm(location, courtOf(db, g)) }))
        .sort((a, b) => a.d - b.d || gameStart(a.g).getTime() - gameStart(b.g).getTime()),
    [db, me.id, location, intensity, freeOnly, openOnly],
  )

  const useGPS = () => {
    if (!navigator.geolocation) return toast('此瀏覽器不支援定位')
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocation({ label: '目前位置', lat: p.coords.latitude, lng: p.coords.longitude })
        setPickLoc(false)
      },
      () => toast('無法取得定位，請改選地區'),
      { timeout: 8000 },
    )
  }

  return (
    <div className="screen with-nav wide">
      <header className="home-head phone-only">
        <Logo />
        <div className="row gap-8">
          <Link to="/chats" className="icon-btn" aria-label="訊息"><IconChat /></Link>
          <Link to="/me" aria-label="個人檔案"><Avatar user={me} size={34} /></Link>
        </div>
      </header>

      <div className="home-grid">
      <div className="home-side">
      <section className="hello">
        <h1>
          {me.displayName}，<br />歡迎回來！
        </h1>
        <Link to="/me/records" className="record-box" aria-label={`戰績 ${stats.wins} 勝 ${stats.losses} 敗`}>
          <span className="record-label">勝場 / 敗場</span>
          <span className="record-num">
            {stats.wins} <i>·</i> {stats.losses}
          </span>
        </Link>
      </section>

      <section className="section">
        <h2 className="section-title">即將到來的球局</h2>
        {upcoming.length === 0 ? (
          <Empty>還沒有排定的球局，從下方挑一場加入吧！</Empty>
        ) : (
          <div className="stack-8">
            {upcoming.map((g) => (
              <GameRow key={g.id} game={g}>
                {g.hostId === me.id && <span className="tag-host">我發起的</span>}
              </GameRow>
            ))}
          </div>
        )}
      </section>
      </div>

      <section className="section home-main">
        <div className="explore-head">
          <h2 className="section-title">{me.displayName}，探索你附近的球局</h2>
          <div className="seg" role="group" aria-label="顯示方式">
            <button className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => pickView('list')}>列表</button>
            <button className={view === 'map' ? 'on' : ''} aria-pressed={view === 'map'} onClick={() => pickView('map')}>地圖</button>
          </div>
        </div>
        <button className="loc-btn" onClick={() => setPickLoc((v) => !v)} aria-expanded={pickLoc}>
          <span className="muted small">UP NEXT</span>
          <span className="loc-label">
            <IconPin width={14} height={14} /> {location.label} ▾
          </span>
        </button>
        {pickLoc && (
          <div className="loc-menu">
            <button onClick={useGPS}><IconLocate width={16} height={16} /> 使用目前位置</button>
            {PRESET_LOCATIONS.map((l) => (
              <button key={l.label} className={l.label === location.label ? 'on' : ''} onClick={() => { setLocation(l); setPickLoc(false) }}>
                {l.label}
              </button>
            ))}
          </div>
        )}

        <div className="chips" role="group" aria-label="篩選">
          {(['all', 'high', 'mid', 'low'] as IntensityFilter[]).map((i) => (
            <button key={i} className={'chip ' + (intensity === i ? 'on' : '')} aria-pressed={intensity === i} onClick={() => setIntensity(i)}>
              {i === 'all' ? '全部強度' : INTENSITY_LABEL[i]}
            </button>
          ))}
          <button className={'chip ' + (freeOnly ? 'on' : '')} aria-pressed={freeOnly} onClick={() => setFreeOnly((v) => !v)}>免費</button>
          <button className={'chip ' + (openOnly ? 'on' : '')} aria-pressed={openOnly} onClick={() => setOpenOnly((v) => !v)}>尚有名額</button>
        </div>

        {view === 'map' ? (
          <GamesMap games={nearby.map(({ g }) => g)} />
        ) : nearby.length === 0 ? (
          <Empty>
            附近暫時沒有符合條件的球局。
            <br />
            <Link to="/create">自己發起一場 →</Link>
          </Empty>
        ) : (
          <div className="game-grid">
            {nearby.map(({ g }) => (
              <GameCard key={g.id} game={g} />
            ))}
          </div>
        )}
      </section>
      </div>
    </div>
  )
}
