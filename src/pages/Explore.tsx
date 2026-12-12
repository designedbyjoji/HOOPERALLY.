import { useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PRESET_LOCATIONS, useMe, useStore } from '../lib/store'
import { courtOf } from '../lib/selectors'
import { courtPhoto } from '../lib/courtPhotos'
import { distanceKm, gameChip, gameStart, INTENSITY_EN, INTENSITY_LABEL, isPast } from '../lib/utils'
import type { Game } from '../types'
import { CourtArt, useUI } from '../components/ui'
import { GamesMap } from '../components/GamesMap'
import { Countdown, GameTicket } from '../components/GameTicket'
import { IconBack, IconLocate } from '../components/Icons'

/**
 * 周邊球局 (GAME MAP): a full-screen map with a basketball on every court that has a game, and a sheet
 * underneath listing those games. On phones the sheet drags up from the bottom; on wide screens it is a
 * panel beside the map.
 */
export function Explore() {
  const { db, location } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const [courtId, setCourtId] = useState<string | null>(null)
  const [open, setOpen] = useState(false)

  const games = useMemo(
    () =>
      db.games
        .filter((g) => !isPast(g) && !g.playerIds.includes(me.id))
        .map((g) => ({ g, d: distanceKm(location, courtOf(db, g)) }))
        .sort((a, b) => a.d - b.d || gameStart(a.g).getTime() - gameStart(b.g).getTime())
        .map(({ g }) => g),
    [db, me.id, location],
  )

  return (
    <div className="gmap-page">
      <header className="gmap-head">
        <button className="gmap-back phone-only" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">GAME MAP</span>
          <span className="gmap-sub">球局地圖</span>
        </h1>
      </header>

      <div className="gmap-body">
        <GamesMap games={games} selectedCourtId={courtId} onSelect={(id) => { setCourtId(id); if (id) setOpen(false) }} />
        <Sheet open={open} setOpen={setOpen} title={`${me.displayName}，探索你附近的球局`}>
          <LocationPicker />
          {games.length === 0 ? (
            <p className="gmap-empty">
              附近暫時沒有球局。
              <br />
              <Link to="/create">自己發起一場 →</Link>
            </p>
          ) : (
            <div className="photo-list">
              {games.map((g) => <PhotoTicket key={g.id} game={g} />)}
            </div>
          )}
        </Sheet>
      </div>
    </div>
  )
}

/** Bottom sheet: drag or tap the top to open / close it. Static side panel on wide screens (CSS). */
function Sheet({ open, setOpen, title, children }: { open: boolean; setOpen: (v: boolean) => void; title: string; children: ReactNode }) {
  const [drag, setDrag] = useState<number | null>(null)
  const start = useRef<{ y: number; moved: boolean } | null>(null)

  const down = (e: ReactPointerEvent) => {
    if (e.button !== 0) return
    start.current = { y: e.clientY, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const move = (e: ReactPointerEvent) => {
    if (!start.current) return
    const dy = e.clientY - start.current.y
    if (Math.abs(dy) > 6) start.current.moved = true
    if (start.current.moved) setDrag(dy)
  }
  const up = (e: ReactPointerEvent) => {
    const s = start.current
    start.current = null
    if (!s) return
    const dy = e.clientY - s.y
    if (!s.moved) setOpen(!open)
    else if (dy < -40) setOpen(true)
    else if (dy > 40) setOpen(false)
    setDrag(null)
  }

  return (
    <section
      className={'gmap-sheet' + (open ? ' open' : '') + (drag !== null ? ' dragging' : '')}
      style={drag !== null ? ({ '--drag': `${drag}px` } as CSSProperties) : undefined}
      aria-label="周邊球局列表"
    >
      <div
        className="gmap-sheet-top"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => { start.current = null; setDrag(null) }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(!open) } }}
      >
        <span className="gmap-handle" aria-hidden />
        <h2 className="gmap-sheet-title">{title}</h2>
      </div>
      <div className="gmap-sheet-body">{children}</div>
    </section>
  )
}

/** 準備上場 + the area the list is sorted around, with a menu of districts and GPS. */
function LocationPicker() {
  const { location, setLocation } = useStore()
  const { toast } = useUI()
  const [pick, setPick] = useState(false)

  const useGPS = () => {
    if (!navigator.geolocation) return toast('此瀏覽器不支援定位')
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocation({ label: '目前位置', lat: p.coords.latitude, lng: p.coords.longitude })
        setPick(false)
      },
      () => toast('無法取得定位，請改選地區'),
      { timeout: 8000 },
    )
  }

  return (
    <div className="gmap-loc">
      <span className="gmap-loc-label">準備上場</span>
      <button className="gmap-loc-btn" onClick={() => setPick((v) => !v)} aria-expanded={pick}>
        {location.label}
      </button>
      {pick && (
        <div className="loc-menu">
          <button onClick={useGPS}><IconLocate width={16} height={16} /> 使用目前位置</button>
          {PRESET_LOCATIONS.map((l) => (
            <button key={l.label} className={l.label === location.label ? 'on' : ''} onClick={() => { setLocation(l); setPick(false) }}>
              {l.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Court photo on top, the dark ticket below. */
function PhotoTicket({ game }: { game: Game }) {
  const { db } = useStore()
  const court = courtOf(db, game)
  const photo = courtPhoto(court.id)
  return (
    <div className="photo-ticket">
      {photo ? <img className="photo-ticket-img" src={photo} alt={court.name} loading="lazy" /> : <CourtArt court={court} height={150} className="photo-ticket-img" />}
      <GameTicket
        game={game}
        chip={gameChip(game)}
        side={<Countdown game={game} />}
        tags={
          <span className={`i-tag i-${game.intensity}`}>
            <b>{INTENSITY_LABEL[game.intensity]}</b> {INTENSITY_EN[game.intensity]}
          </span>
        }
      />
    </div>
  )
}
