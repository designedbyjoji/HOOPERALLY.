import { useEffect, useMemo, useState } from 'react'
import { AdvancedMarker, APIProvider, ColorScheme, Map, useApiLoadingStatus, APILoadingStatus, useMap } from '@vis.gl/react-google-maps'
import type { Court, Game } from '../types'
import { useStore } from '../lib/store'
import { courtOf } from '../lib/selectors'
import { distanceKm, formatKm } from '../lib/utils'
import { Empty, GameRow } from './ui'
import { IconLocate } from './Icons'

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined
// Advanced markers need a Map ID. DEMO_MAP_ID works for development; make your own in
// Google Cloud → Google Maps Platform → Map management for production.
const MAP_ID = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined) || 'DEMO_MAP_ID'

interface CourtPin {
  court: Court
  games: Game[]
}

/** Map of nearby courts. Each pin is a court; its number is how many listed games are there. */
export function GamesMap({ games }: { games: Game[] }) {
  if (!API_KEY) {
    return (
      <div className="map-frame map-missing">
        <b>地圖尚未設定</b>
        <span className="muted small">在 .env.local 加入 VITE_GOOGLE_MAPS_API_KEY 後重新啟動 dev server。</span>
      </div>
    )
  }
  return (
    <APIProvider apiKey={API_KEY} language="zh-TW" region="TW">
      <MapView games={games} />
    </APIProvider>
  )
}

function MapView({ games }: { games: Game[] }) {
  const { db, location } = useStore()
  const status = useApiLoadingStatus()
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const pins = useMemo<CourtPin[]>(() => {
    const byCourt = new globalThis.Map<string, CourtPin>()
    for (const g of games) {
      const court = courtOf(db, g)
      const pin = byCourt.get(court.id) ?? { court, games: [] }
      pin.games.push(g)
      byCourt.set(court.id, pin)
    }
    return [...byCourt.values()].sort((a, b) => distanceKm(location, a.court) - distanceKm(location, b.court))
  }, [db, games, location])

  // Drop the selection if filters remove that court.
  const selected = pins.find((p) => p.court.id === selectedId) ?? null

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="map-frame map-missing">
        <b>地圖載入失敗</b>
        <span className="muted small">請確認 API key 已啟用 Maps JavaScript API，且網域在允許清單內。</span>
      </div>
    )
  }

  return (
    <div className="map-wrap">
      <div className="map-frame">
        <Map
          mapId={MAP_ID}
          colorScheme={ColorScheme.DARK}
          defaultCenter={location}
          defaultZoom={13}
          gestureHandling="greedy"
          disableDefaultUI
          clickableIcons={false}
          onClick={() => setSelectedId(null)}
        >
          <AdvancedMarker position={location} zIndex={1} title="你的位置">
            <span className="map-me" aria-label="你的位置" />
          </AdvancedMarker>
          {pins.map(({ court, games: gs }) => {
            const on = court.id === selectedId
            return (
              <AdvancedMarker
                key={court.id}
                position={court}
                zIndex={on ? 10 : 2}
                title={`${court.name}：${gs.length} 場球局`}
                onClick={() => setSelectedId(on ? null : court.id)}
              >
                <span className={'map-pin' + (on ? ' on' : '')}>{gs.length}</span>
              </AdvancedMarker>
            )
          })}
          <Recenter />
        </Map>
      </div>

      {selected ? (
        <div className="map-sheet">
          <div className="map-sheet-head">
            <div>
              <b>{selected.court.name}</b>
              <div className="muted small">
                {selected.court.indoor ? '室內' : '戶外'} · {formatKm(distanceKm(location, selected.court))} · {selected.games.length} 場球局
              </div>
            </div>
            <a
              className="btn btn-ghost btn-small"
              href={`https://www.google.com/maps/dir/?api=1&destination=${selected.court.lat},${selected.court.lng}`}
              target="_blank"
              rel="noreferrer"
            >
              導航
            </a>
          </div>
          <div className="stack-8">
            {selected.games.map((g) => (
              <GameRow key={g.id} game={g} />
            ))}
          </div>
        </div>
      ) : pins.length === 0 ? (
        <Empty>地圖範圍內沒有符合條件的球局。</Empty>
      ) : (
        <p className="muted small map-hint">點選地圖上的球場，查看可加入的球局</p>
      )}
    </div>
  )
}

/** Keeps the map centred on the chosen location, with a button to jump back to it. */
function Recenter() {
  const map = useMap()
  const { location } = useStore()
  useEffect(() => {
    map?.panTo(location)
  }, [map, location])
  return (
    <button className="map-recenter" onClick={() => { map?.panTo(location); map?.setZoom(14) }} aria-label="回到我的位置">
      <IconLocate width={20} height={20} />
    </button>
  )
}
