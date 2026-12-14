import { useEffect, useRef } from 'react'
import { AdvancedMarker, APILoadingStatus, APIProvider, ColorScheme, Map, useApiLoadingStatus, useMap } from '@vis.gl/react-google-maps'
import type { Court } from '../types'
import { useStore } from '../lib/store'
import { courtArea, mapsUrl } from '../lib/courts'
import { FigmaCourt, IconMapsPin } from './Icons'

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined
const MAP_ID = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined) || 'DEMO_MAP_ID'

interface Props {
  courts: Court[]
  selectedId: string | null
  onSelect: (courtId: string | null) => void
}

/** 收藏球場, map view: a dark-red court marker per saved court; tapping one shows its card. */
export function FavoriteCourtsMap(props: Props) {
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

function MapView({ courts, selectedId, onSelect }: Props) {
  const { location } = useStore()
  const status = useApiLoadingStatus()
  const selected = courts.find((c) => c.id === selectedId) ?? null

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
        defaultCenter={selected ?? location}
        defaultZoom={13}
        gestureHandling="greedy"
        disableDefaultUI
        clickableIcons={false}
        onClick={() => onSelect(null)}
      >
        <AdvancedMarker position={location} zIndex={1} title="你的位置">
          <span className="map-me" aria-label="你的位置" />
        </AdvancedMarker>
        {courts.map((c) => {
          const on = c.id === selectedId
          return (
            <AdvancedMarker key={c.id} position={c} zIndex={on ? 10 : 2} title={c.name} onClick={() => onSelect(on ? null : c.id)}>
              <span className={'ball-pin fc-pin' + (on ? ' on' : '')}>
                <FigmaCourt width={40} />
              </span>
            </AdvancedMarker>
          )
        })}
        {selected && (
          <AdvancedMarker position={selected} zIndex={20} clickable>
            {/* clicks inside the card must not reach the map (which would close it) */}
            <div className="fc-pop" onClick={(e) => e.stopPropagation()}>
              <div className="fc-pop-text">
                <b className="ellipsis">{selected.name}</b>
                <span>{courtArea(selected)}</span>
              </div>
              <a className="fc-maps" href={mapsUrl(selected)} target="_blank" rel="noreferrer" aria-label={`在 Google 地圖打開 ${selected.name}`}>
                <IconMapsPin width={18} height={26} />
              </a>
            </div>
          </AdvancedMarker>
        )}
        <FitCourts courts={courts} selected={selected} />
      </Map>
    </div>
  )
}

/** Frames every saved court once the map is ready, then brings a tapped court into view. */
function FitCourts({ courts, selected }: { courts: Court[]; selected: Court | null }) {
  const map = useMap()
  const framed = useRef(false)

  useEffect(() => {
    if (!map || framed.current) return
    framed.current = true
    if (selected) {
      map.setCenter(selected)
      map.setZoom(14)
      map.panBy(0, -80)
    } else if (courts.length === 1) {
      map.setCenter(courts[0])
      map.setZoom(14)
    } else if (courts.length > 1) {
      const lats = courts.map((c) => c.lat)
      const lngs = courts.map((c) => c.lng)
      map.fitBounds(
        { north: Math.max(...lats), south: Math.min(...lats), east: Math.max(...lngs), west: Math.min(...lngs) },
        { top: 140, right: 60, bottom: 160, left: 60 },
      )
    }
  }, [map, courts, selected])

  useEffect(() => {
    // leave room above the marker for the card
    if (map && selected && framed.current) {
      map.panTo(selected)
      map.panBy(0, -80)
    }
  }, [map, selected])

  return null
}
