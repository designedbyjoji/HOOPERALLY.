import { useEffect, useMemo, useState } from 'react'
import { AdvancedMarker, APIProvider, APILoadingStatus, ColorScheme, Map, useApiLoadingStatus, useMap } from '@vis.gl/react-google-maps'
import type { Court, Game } from '../types'
import { useStore } from '../lib/store'
import type { UserLocation } from '../lib/store'
import { courtOf } from '../lib/selectors'
import { countdown, gameChip, gameStart, isPast } from '../lib/utils'
import { IconLocate } from './Icons'
import { Countdown, GameTicket } from './GameTicket'

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined
// Advanced markers need a Map ID. DEMO_MAP_ID works for development; make your own in
// Google Cloud → Google Maps Platform → Map management for production.
const MAP_ID = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined) || 'DEMO_MAP_ID'

interface CourtPin {
  court: Court
  games: Game[]
}

interface Props {
  /** the map's centre and the blue dot */
  here: UserLocation
  games: Game[]
  selectedCourtId: string | null
  onSelect: (courtId: string | null) => void
  /** the locate button: find the device again (the map then follows `here`) */
  onLocate: () => void
}

/** Full-bleed map of 周邊球局: a basketball marker per court; tapping one shows its games above it. */
export function GamesMap(props: Props) {
  if (!API_KEY) {
    return (
      <div className="gmap-map map-missing">
        <b>地圖尚未設定</b>
        <span className="muted small">在 .env.local 加入 VITE_GOOGLE_MAPS_API_KEY 後重新啟動 dev server。</span>
      </div>
    )
  }
  return (
    <APIProvider apiKey={API_KEY} language="zh-TW" region="TW">
      <MapView {...props} />
    </APIProvider>
  )
}

function MapView({ here, games, selectedCourtId, onSelect, onLocate }: Props) {
  const { db } = useStore()
  const status = useApiLoadingStatus()

  const pins = useMemo<CourtPin[]>(() => {
    const byCourt = new globalThis.Map<string, CourtPin>()
    for (const g of games) {
      const court = courtOf(db, g)
      const pin = byCourt.get(court.id) ?? { court, games: [] }
      pin.games.push(g)
      byCourt.set(court.id, pin)
    }
    // a court's games run soonest first, so the card opens on the next one
    for (const pin of byCourt.values()) pin.games.sort((a, b) => gameStart(a).getTime() - gameStart(b).getTime())
    return [...byCourt.values()]
  }, [db, games])

  const selected = pins.find((p) => p.court.id === selectedCourtId) ?? null

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="gmap-map map-missing">
        <b>地圖載入失敗</b>
        <span className="muted small">請確認 API key 已啟用 Maps JavaScript API，且網域在允許清單內。</span>
      </div>
    )
  }

  return (
    <div className="gmap-map">
      <Map
        mapId={MAP_ID}
        colorScheme={ColorScheme.DARK}
        defaultCenter={here}
        defaultZoom={14}
        gestureHandling="greedy"
        disableDefaultUI
        clickableIcons={false}
        onClick={() => onSelect(null)}
      >
        <AdvancedMarker position={here} zIndex={1} title="你的位置">
          <span className="map-me" aria-label="你的位置" />
        </AdvancedMarker>
        {pins.map(({ court, games: gs }) => {
          const on = court.id === selectedCourtId
          // a game under way here: dark-grey ball with the spinning colour ring (like a 進行中 ticket)
          const live = gs.some((g) => !isPast(g) && countdown(g).kind === 'live')
          return (
            <AdvancedMarker
              key={court.id}
              position={court}
              zIndex={on ? 10 : 2}
              title={`${court.name}：${gs.length} 場球局`}
              onClick={() => onSelect(on ? null : court.id)}
            >
              <span className={'ball-pin' + (live ? ' live' : '') + (on ? ' on' : '')}>
                <BallMark />
                {gs.length > 1 && <b>{gs.length}</b>}
              </span>
            </AdvancedMarker>
          )
        })}
        {selected && (
          // `clickable`: a marker without a click handler gets pointer-events: none from the library,
          // so taps on the card would fall through to the map instead of opening the game
          <AdvancedMarker position={selected.court} zIndex={20} clickable>
            <MapPop key={selected.court.id} games={selected.games} />
          </AdvancedMarker>
        )}
        <FollowMap here={here} selected={selected?.court ?? null} onLocate={onLocate} />
      </Map>
    </div>
  )
}

/** The card above a tapped court: one game at a time; a court with several pages through them. */
function MapPop({ games }: { games: Game[] }) {
  const [i, setI] = useState(0)
  const n = games.length
  const at = Math.min(i, n - 1)
  const g = games[at]
  return (
    // clicks inside must not reach the map (which would close the card)
    <div className="map-pop" onClick={(e) => e.stopPropagation()}>
      <GameTicket key={g.id} game={g} chip={gameChip(g)} side={<Countdown game={g} />} className="ticket-mini" />
      {n > 1 && (
        <div className="map-pager">
          <button type="button" onClick={() => setI((at - 1 + n) % n)} aria-label="上一場">
            <PagerArrow left />
          </button>
          <span aria-live="polite"><b>{at + 1}</b> / {n}</span>
          <button type="button" onClick={() => setI((at + 1) % n)} aria-label="下一場">
            <PagerArrow />
          </button>
        </div>
      )}
    </div>
  )
}

function PagerArrow({ left = false }: { left?: boolean }) {
  return (
    <svg width="9" height="15" viewBox="0 0 9 15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={left ? 'M7.5 1.5l-6 6 6 6' : 'M1.5 1.5l6 6-6 6'} />
    </svg>
  )
}

/** White basketball on the marker. */
function BallMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.7" aria-hidden>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M2.5 12h19M12 2.5v19M5.4 5.2c3.6 3.4 3.6 10.2 0 13.6M18.6 5.2c-3.6 3.4-3.6 10.2 0 13.6" />
    </svg>
  )
}

/** Recentres on the chosen location, brings a tapped court into view, and offers a button back to you. */
function FollowMap({ here, selected, onLocate }: { here: UserLocation; selected: Court | null; onLocate: () => void }) {
  const map = useMap()
  const { lat, lng } = here
  useEffect(() => {
    map?.panTo({ lat, lng })
  }, [map, lat, lng])
  useEffect(() => {
    // leave room above the ball for the card
    if (map && selected) {
      map.panTo(selected)
      map.panBy(0, -110)
    }
  }, [map, selected])
  return (
    <button className="map-recenter gmap-recenter" onClick={() => { map?.panTo(here); map?.setZoom(15); onLocate() }} aria-label="回到我的位置">
      <IconLocate width={20} height={20} />
    </button>
  )
}
