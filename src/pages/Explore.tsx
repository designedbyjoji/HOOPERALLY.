import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import type { UserLocation } from '../lib/store'
import { followPosition, mayAskForPosition } from '../lib/geo'
import { isNative } from '../lib/native'
import { DistrictMenu } from '../components/DistrictMenu'
import { courtOf, onMapFor, userOf } from '../lib/selectors'
import { distanceKm, formatDotDate, gameStart, INTENSITY_EN, INTENSITY_LABEL, isPast, MAX_PLAYERS } from '../lib/utils'
import type { Game } from '../types'
import { Avatar, PrivateTag, Seats, useUI } from '../components/ui'
import { GamesMap } from '../components/GamesMap'
import { FigmaBill100, IconBack, IconCheck, IconPinSolid, IconPlus } from '../components/Icons'
import { Countdown } from '../components/GameTicket'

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
  const [sortBy, setSortBy] = useState<SortBy>('distance')
  // where the map centres and the list sorts from: the device's position when we may have it,
  // otherwise (or once a district is picked below) the saved district
  const [here, setHere] = useState<UserLocation>(location)
  const picked = useRef(false)
  const { toast } = useUI()

  // Follow the device: the last known position at once, then quicker and better readings as they come.
  const stopFollow = useRef(() => {})
  const follow = (onFirst?: () => void) => {
    stopFollow.current()
    let first = true
    stopFollow.current = followPosition(
      (l) => {
        setHere(l)
        if (first) onFirst?.()
        first = false
      },
      () => toast(
        isNative ? '無法取得定位，請到手機「設定」允許 HOOPERALLY. 使用位置，或改選地區'
          : navigator.geolocation ? '無法取得定位，請到瀏覽器設定允許位置存取，或改選地區' : '此瀏覽器不支援定位',
      ),
    )
  }
  const pickArea = (l: UserLocation) => {
    picked.current = true
    stopFollow.current()
    setHere(l)
  }

  useEffect(() => {
    let live = true
    mayAskForPosition().then((ok) => {
      // refused or unavailable: stay on the saved district, quietly
      if (!ok || !live || picked.current) return
      stopFollow.current = followPosition(setHere)
    })
    return () => { live = false; stopFollow.current() }
  }, [])

  const games = useMemo(
    () =>
      db.games
        // every upcoming game, including the ones you host or have joined
        // 私人球局 only for the host's friends (a chat invite still brings it into db.games)
        .filter((g) => !isPast(g) && onMapFor(db, me.id, g))
        .map((g) => ({ g, d: distanceKm(here, courtOf(db, g)) }))
        .map((x) => ({ ...x, t: gameStart(x.g).getTime() }))
        .sort((a, b) => (sortBy === 'time' ? a.t - b.t || a.d - b.d : a.d - b.d || a.t - b.t))
        .map(({ g }) => g),
    [db, me.id, here, sortBy],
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
        <Link to="/create" className="gmap-plus" aria-label="建立球局">
          <IconPlus width={28} height={28} strokeWidth={2.4} />
        </Link>
      </header>

      <div className="gmap-body">
        <GamesMap here={here} games={games} selectedCourtId={courtId} onSelect={(id) => { setCourtId(id); if (id) setOpen(false) }} onLocate={() => follow()} />
        <Sheet open={open} setOpen={setOpen} title={`${me.displayName}，探索你附近的球局`}>
          <LocationPicker here={here} onPick={pickArea} onGPS={follow} />
          {games.length === 0 ? (
            <p className="gmap-empty">
              附近暫時沒有球局。
              <br />
              <Link to="/create">自己發起一場 →</Link>
            </p>
          ) : (
            <>
            <div className="gmap-list-head">
              <span className="gmap-loc-label">{games.length} 場球局</span>
              {games.length > 1 && <SortButton value={sortBy} onChange={setSortBy} />}
            </div>
            <div className="mg-list">
              {games.map((g) => <MapGameCard key={g.id} game={g} />)}
            </div>
            </>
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

type SortBy = 'distance' | 'time'

const SORTS: { id: SortBy; label: string }[] = [
  { id: 'distance', label: '距離最近' },
  { id: 'time', label: '時間最早' },
]

/** "排序" pill above the list; opens a sheet to pick how the list is ordered. */
function SortButton({ value, onChange }: { value: SortBy; onChange: (v: SortBy) => void }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <>
      <button type="button" className="sort-btn" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <IconSort />
        排序
      </button>
      {open && createPortal(
        // on the body: the list's sheet is transformed, which would trap a fixed backdrop inside it
        <div className="sort-backdrop" onClick={() => setOpen(false)}>
          <div className="sort-sheet" role="dialog" aria-modal="true" aria-labelledby="sort-title" onClick={(e) => e.stopPropagation()}>
            <span className="sort-handle" aria-hidden />
            <h3 id="sort-title">排序方式</h3>
            <ul>
              {SORTS.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    className={o.id === value ? 'on' : ''}
                    aria-pressed={o.id === value}
                    onClick={() => { onChange(o.id); setOpen(false) }}
                  >
                    {o.label}
                    {o.id === value && <IconCheck width={24} height={24} strokeWidth={2.4} />}
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="sort-cancel" onClick={() => setOpen(false)}>取消</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

/** Up and down arrows. */
function IconSort() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5.5 5.5 9 2l3.5 3.5M5.5 12.5 9 16l3.5-3.5M2 9h14" />
    </svg>
  )
}

/** 準備上場 + the area the list is sorted around, with a menu of districts and GPS. */
function LocationPicker({ here, onPick, onGPS }: {
  here: UserLocation
  onPick: (l: UserLocation) => void
  /** start following the device; `onFirst` once the first position is in */
  onGPS: (onFirst: () => void) => void
}) {
  const { setLocation } = useStore()
  const [pick, setPick] = useState(false)

  return (
    <div className="gmap-loc">
      <span className="gmap-loc-label">準備上場</span>
      <button className="gmap-loc-btn" onClick={() => setPick((v) => !v)} aria-expanded={pick}>
        {here.label}
      </button>
      {pick && (
        <DistrictMenu current={here.label} onGPS={() => onGPS(() => setPick(false))} onPick={(l) => { setLocation(l); onPick(l); setPick(false) }} />
      )}
    </div>
  )
}

/**
 * List card: title, when / where, intensity and the host. The arrow pulls out a drawer underneath with
 * the seats and the fee. The whole card opens the game.
 */
function MapGameCard({ game }: { game: Game }) {
  const { db } = useStore()
  const me = useMe()
  const [open, setOpen] = useState(false)
  const court = courtOf(db, game)
  const host = userOf(db, game.hostId)
  const limited = game.capacity < MAX_PLAYERS
  return (
    <div className={'mg-wrap' + (open ? ' open' : '')}>
      <article className="mg-card">
        <div className="mg-top">
          <div className="mg-main">
            <h3 className="mg-title">
              <Link to={`/game/${game.id}`} className="ticket-link">{game.title}</Link>
            </h3>
            <div className="sum-when mg-when">
              <span>{formatDotDate(game.date)}&emsp;{game.startTime} - {game.endTime}</span>
              <span className="sum-place"><IconPinSolid width={8} height={13} /> {court.name}</span>
            </div>
          </div>
          <Countdown game={game} />
        </div>
        <div className="mg-foot">
          <span className="mg-tags">
            <span className={`intensity-tag i-${game.intensity}`}>
              <b>{INTENSITY_LABEL[game.intensity]}</b> {INTENSITY_EN[game.intensity]}
            </span>
            {game.isPrivate && <PrivateTag />}
          </span>
          <button
            type="button"
            className="mg-toggle"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label={open ? '收起人數與費用' : '查看人數與費用'}
          >
            <IconChevron up={!open} />
          </button>
          {host && (
            <Link to={host.id === me.id ? '/me' : `/user/${host.id}`} className="gd-host-chip mg-host">
              <Avatar user={host} size={28} />
              <span>{host.displayName}</span>
            </Link>
          )}
        </div>
      </article>
      <div className="mg-drawer" hidden={!open}>
        <Seats game={game} />
        <span className="mg-count">{game.playerIds.length}{limited ? `/${game.capacity}` : ' 人'}</span>
        <span className="mg-fee">
          {game.fee > 0 ? <><FigmaBill100 /> ${game.fee}/人</> : '免費'}
        </span>
      </div>
    </div>
  )
}

function IconChevron({ up }: { up: boolean }) {
  return (
    <svg width={20} height={12} viewBox="0 0 20 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={up ? 'M3 10l7-7 7 7' : 'M3 2l7 7 7-7'} />
    </svg>
  )
}
