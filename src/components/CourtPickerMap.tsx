import { useEffect, useState } from 'react'
import { AdvancedMarker, APILoadingStatus, APIProvider, ColorScheme, Map, useApiLoadingStatus, useMap } from '@vis.gl/react-google-maps'
import type { Court } from '../types'
import { useStore } from '../lib/store'
import { FigmaCourt, IconCollapse, IconExpand } from './Icons'

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined
const MAP_ID = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined) || 'DEMO_MAP_ID'

/** Step 2 of creating a game: every court as a pin; tap one to choose it. Expands to full screen. */
export function CourtPickerMap({
  courts,
  favoriteIds,
  favoritesOnly = false,
  onFavoritesOnly,
  selectedId,
  onSelect,
}: {
  courts: Court[]
  favoriteIds?: Set<string>
  favoritesOnly?: boolean
  /** Shows the 只顯示收藏球場 switch over the map when given. */
  onFavoritesOnly?: (v: boolean) => void
  selectedId: string
  onSelect: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (!expanded) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setExpanded(false)
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [expanded])

  if (!API_KEY) {
    return (
      <div className="pick-map map-missing">
        <b>地圖尚未設定</b>
        <span className="small">在 .env.local 加入 VITE_GOOGLE_MAPS_API_KEY，或直接在下方搜尋球場。</span>
      </div>
    )
  }

  return (
    <div className={'pick-map' + (expanded ? ' expanded' : '')}>
      <APIProvider apiKey={API_KEY} language="zh-TW" region="TW">
        <PickerMap courts={courts} favoriteIds={favoriteIds} selectedId={selectedId} onSelect={onSelect} expanded={expanded} />
      </APIProvider>
      {onFavoritesOnly && (
        <label className="map-fav-switch">
          <span>只顯示收藏球場</span>
          <button
            type="button"
            role="switch"
            aria-checked={favoritesOnly}
            aria-label="只顯示收藏球場"
            className={'toggle' + (favoritesOnly ? ' on' : '')}
            onClick={() => onFavoritesOnly(!favoritesOnly)}
          >
            <i />
          </button>
        </label>
      )}
      <button type="button" className="map-expand" onClick={() => setExpanded((v) => !v)} aria-label={expanded ? '縮小地圖' : '放大地圖'}>
        {expanded ? <IconCollapse /> : <IconExpand />}
      </button>
    </div>
  )
}

function PickerMap({ courts, favoriteIds, selectedId, onSelect, expanded }: { courts: Court[]; favoriteIds?: Set<string>; selectedId: string; onSelect: (id: string) => void; expanded: boolean }) {
  const { location } = useStore()
  const status = useApiLoadingStatus()
  const selected = courts.find((c) => c.id === selectedId)

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="map-missing">
        <b>地圖載入失敗</b>
        <span className="small">請直接在下方搜尋球場。</span>
      </div>
    )
  }

  return (
    <Map
      mapId={MAP_ID}
      colorScheme={ColorScheme.DARK}
      defaultCenter={selected ?? location}
      defaultZoom={selected ? 15 : 13}
      gestureHandling={expanded ? 'greedy' : 'cooperative'}
      disableDefaultUI
      clickableIcons={false}
    >
      {courts.map((c) => {
        const on = c.id === selectedId
        return (
          <AdvancedMarker key={c.id} position={c} zIndex={on ? 10 : favoriteIds?.has(c.id) ? 5 : 1} title={c.name} onClick={() => onSelect(c.id)}>
            <span className={'ball-pin fc-pin pick-pin' + (on ? ' on' : '')}>
              <FigmaCourt width={40} />
              {favoriteIds?.has(c.id) && <b className="pick-fav" aria-label="收藏球場">★</b>}
              <span className="pick-pin-name">{c.name}</span>
            </span>
          </AdvancedMarker>
        )
      })}
      <FollowSelection target={selected} />
    </Map>
  )
}

function FollowSelection({ target }: { target?: Court }) {
  const map = useMap()
  useEffect(() => {
    if (!map || !target) return
    map.panTo(target)
    if ((map.getZoom() ?? 0) < 15) map.setZoom(15)
  }, [map, target])
  return null
}
