import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { courtArea, courtMapImage, mapsUrl } from '../lib/courts'
import { placesConfigured, usePlaceSearch } from '../lib/places'
import type { PlaceSuggestion } from '../lib/places'
import { distanceKm } from '../lib/utils'
import type { Court } from '../types'
import { CourtArt, useUI } from '../components/ui'
import { FavoriteCourtsMap } from '../components/FavoriteCourtsMap'
import { FigmaCourt, IconBack, IconListSolid, IconMapSolid, IconMapsPin, IconMore, IconPlus, IconSearch } from '../components/Icons'

type View = 'list' | 'map'
const VIEW_KEY = 'hooperally.courtsView'

/**
 * 收藏球場 (HOOP COURT): the courts the user saved, as a list or on a map (the glass switch flips
 * between them and is remembered). The default (常去球場) comes first.
 */
export function FavoriteCourts() {
  const { db, setDefaultFavoriteCourt, removeFavoriteCourt } = useStore()
  const { confirm, toast } = useUI()
  const nav = useNavigate()
  const [view, setViewState] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'map' ? 'map' : 'list'))
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [menuFor, setMenuFor] = useState<Court | null>(null)

  const setView = (v: View) => {
    setViewState(v)
    localStorage.setItem(VIEW_KEY, v)
  }

  const saved = useMemo(
    () => db.favoriteCourts.flatMap((f) => {
      const court = db.courts.find((c) => c.id === f.courtId)
      return court ? [{ court, isDefault: f.isDefault }] : []
    }),
    [db.favoriteCourts, db.courts],
  )
  const main = saved.find((s) => s.isDefault)?.court
  const rest = saved.filter((s) => s.court !== main).map((s) => s.court)

  const makeDefault = async (c: Court) => {
    setMenuFor(null)
    const r = await setDefaultFavoriteCourt(c.id)
    toast(r.ok ? '已設為常去球場' : r.error)
  }

  const remove = async (c: Court) => {
    setMenuFor(null)
    if (!(await confirm({ title: `取消收藏「${c.name}」？`, confirmText: '取消收藏', danger: true }))) return
    const r = await removeFavoriteCourt(c.id)
    if (!r.ok) toast(r.error)
    else if (selectedId === c.id) setSelectedId(null)
  }

  const head = (
    <header className="gmap-head set-head fc-head">
      <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/me'))} aria-label="返回">
        <IconBack width={26} height={26} />
      </button>
      <h1 className="gmap-title">
        <span className="wordmark">HOOP COURT</span>
        <span className="gmap-sub">收藏球場</span>
      </h1>
      <div className="fc-head-end">
        {view === 'list' && (
          <button type="button" className="gmap-plus" onClick={() => setAdding(true)} aria-label="新增球場">
            <IconPlus width={26} height={26} strokeWidth={2.4} />
          </button>
        )}
        <ViewSwitch view={view} onChange={setView} className="fc-switch-head" />
      </div>
    </header>
  )
  // phone: the switch floats just above the tab bar instead of crowding the title
  const floatSwitch = <ViewSwitch view={view} onChange={setView} className="fc-switch-float" />

  const sheets = (
    <>
      {adding && <AddSheet onClose={() => setAdding(false)} onAdded={(id) => setSelectedId(id)} />}
      {menuFor && (
        <div className="sheet-backdrop" onClick={() => setMenuFor(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="fc-menu-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="fc-menu-title" className="ellipsis">{menuFor.name}</h2>
            <div className="stack-8">
              {menuFor.id !== main?.id && (
                <button className="sheet-option" onClick={() => makeDefault(menuFor)}><b>設為常去球場（主場）</b></button>
              )}
              <button className="sheet-option" onClick={() => { setMenuFor(null); setSelectedId(menuFor.id); setView('map') }}><b>在地圖上查看</b></button>
              <button className="sheet-option" onClick={() => remove(menuFor)}><b className="pl-danger">取消收藏</b></button>
            </div>
            <button className="btn btn-ghost btn-block" onClick={() => setMenuFor(null)}>取消</button>
          </div>
        </div>
      )}
    </>
  )

  if (view === 'map') {
    return (
      <div className="gmap-page fc-map-page">
        {head}
        <div className="gmap-body">
          <FavoriteCourtsMap courts={saved.map((s) => s.court)} selectedId={selectedId} onSelect={setSelectedId} />
          <button type="button" className="fc-add-glass" onClick={() => setAdding(true)}>
            新增球場 <IconPlus width={22} height={22} strokeWidth={2.4} />
          </button>
        </div>
        {floatSwitch}
        {sheets}
      </div>
    )
  }

  return (
    <div className="set-page">
      {head}

      <div className="page pl-body fc-body">
        {main ? (
          <section className="pl-main" aria-labelledby="fc-main">
            <h2 id="fc-main" className="set-label">常去球場（主場）</h2>
            <CourtCard court={main} big onMenu={() => setMenuFor(main)} />
          </section>
        ) : (
          <div className="pl-main pl-empty">
            <FigmaCourt width={72} />
            <p>還沒有收藏的球場。<br />把常打的球場加進來，揪團時就能快速找到。</p>
          </div>
        )}

        {main && <hr className={'pl-rule' + (rest.length ? '' : ' wide-rule')} />}

        {rest.length > 0 && (
          <section className="pl-others" aria-labelledby="fc-others">
            <h2 id="fc-others" className="set-label pl-others-label">其他球場</h2>
            <div className="pl-list">
              {rest.map((c) => <CourtCard key={c.id} court={c} onMenu={() => setMenuFor(c)} />)}
            </div>
          </section>
        )}
      </div>

      {floatSwitch}
      {sheets}
    </div>
  )
}

/** Glass pill with a list and a map segment; the lit segment slides between them. */
function ViewSwitch({ view, onChange, className = '' }: { view: View; onChange: (v: View) => void; className?: string }) {
  return (
    <div className={'view-switch ' + className} role="group" aria-label="顯示方式">
      <span className={'view-switch-pill' + (view === 'map' ? ' right' : '')} aria-hidden />
      <button type="button" aria-pressed={view === 'list'} aria-label="列表" onClick={() => onChange('list')}>
        <IconListSolid width={22} height={22} />
      </button>
      <button type="button" aria-pressed={view === 'map'} aria-label="地圖" onClick={() => onChange('map')}>
        <IconMapSolid width={22} height={22} />
      </button>
    </div>
  )
}

function CourtCard({ court, big = false, onMenu }: { court: Court; big?: boolean; onMenu: () => void }) {
  return (
    <article className={'fc-card' + (big ? ' big' : '')}>
      <CourtMap court={court} big={big} />
      <div className="fc-text">
        <h3>
          <span>{court.name}</span>
          <a className="fc-maps" href={mapsUrl(court)} target="_blank" rel="noreferrer" aria-label={`在 Google 地圖打開 ${court.name}`}>
            <IconMapsPin width={big ? 20 : 17} height={big ? 29 : 25} />
          </a>
        </h3>
        <span>{courtArea(court)}</span>
      </div>
      <button type="button" className="pl-more" onClick={onMenu} aria-label={`${court.name} 的選項`}>
        <IconMore />
      </button>
    </article>
  )
}

/** The card's picture: a dark still map around the court with a pin on it. Falls back to the drawn court. */
function CourtMap({ court, big }: { court: Court; big: boolean }) {
  const [failed, setFailed] = useState(false)
  // big cards are square; the rest are wide (sized for the largest layout, cropped by CSS)
  const src = courtMapImage(court, big ? 220 : 160, big ? 220 : 100, big ? 16 : 15)
  if (!src || failed) return <CourtArt court={court} height={0} className="fc-photo" />
  return (
    <span className="fc-photo fc-mapimg">
      <img src={src} alt={`${court.name} 附近的地圖`} loading="lazy" onError={() => setFailed(true)} />
      <i className="fc-mapimg-pin" aria-hidden />
    </span>
  )
}

function AddSheet({ onClose, onAdded }: { onClose: () => void; onAdded: (courtId: string) => void }) {
  const { db, location, addPlace, addFavoriteCourt } = useStore()
  const { toast } = useUI()
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const google = usePlaceSearch(q, location)

  const savedIds = new Set(db.favoriteCourts.map((f) => f.courtId))
  const term = q.trim()
  const local = db.courts
    .filter((c) => !savedIds.has(c.id) && (!term || c.name.includes(term) || c.address.includes(term)))
    .sort((a, b) => distanceKm(location, a) - distanceKm(location, b))
  // A Google result that is already a court shows as that court (or not at all when it's saved).
  const byPlace = new Map(db.courts.filter((c) => c.placeId).map((c) => [c.placeId!, c]))
  const known = google.results.flatMap((s) => {
    const c = byPlace.get(s.placeId)
    return c && !savedIds.has(c.id) && !local.includes(c) ? [c] : []
  })
  const places = google.results.filter((s) => !byPlace.has(s.placeId))
  const courts = [...local, ...known]

  const save = async (courtId: string, name: string) => {
    const r = await addFavoriteCourt(courtId)
    if (!r.ok) return toast(r.error)
    toast(`已收藏「${name}」`)
    onAdded(courtId)
    onClose()
  }

  const addCourt = async (c: Court) => {
    if (busy) return
    setBusy(true)
    await save(c.id, c.name)
    setBusy(false)
  }

  const addGoogle = async (s: PlaceSuggestion) => {
    if (busy) return
    setBusy(true)
    try {
      const place = await google.take(s)
      const r = await addPlace(place)
      if (!r.ok) toast(r.error)
      else await save(r.value, place.name)
    } catch (e) {
      toast((e as Error).message)
    }
    setBusy(false)
  }

  return (
    <div className="sheet-backdrop" onClick={busy ? undefined : onClose}>
      <div className="sheet fc-sheet" role="dialog" aria-modal="true" aria-labelledby="fc-add-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="fc-add-title">新增球場</h2>
        <label className="fc-search">
          <IconSearch width={18} height={18} />
          <input type="search" autoFocus placeholder="搜尋任何地點，例如：臺大中央籃球場" aria-label="搜尋球場或地點" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="fc-pick-list" aria-busy={busy || google.loading}>
          {courts.map((c) => (
            <button key={c.id} type="button" className="sheet-option" onClick={() => addCourt(c)} disabled={busy}>
              <b>{c.name}</b>
              <span className="muted small">{courtArea(c)}</span>
            </button>
          ))}
          {term && placesConfigured && (
            <>
              <h3 className="fc-pick-head">Google 地圖上的地點{google.loading && <span className="muted"> · 搜尋中…</span>}</h3>
              {places.map((s) => (
                <button key={s.placeId} type="button" className="sheet-option fc-place" onClick={() => addGoogle(s)} disabled={busy}>
                  <b><IconMapsPin width={12} height={17} /> {s.name}</b>
                  <span className="muted small">{s.detail}</span>
                </button>
              ))}
              {google.error && <p className="pl-error">{google.error}</p>}
              {!google.loading && !google.error && places.length === 0 && [...term].length >= 2 && (
                <p className="muted small fc-pick-empty">Google 地圖上也找不到「{term}」</p>
              )}
              {[...term].length < 2 && <p className="muted small fc-pick-empty">再多打一個字，就會搜尋 Google 地圖</p>}
            </>
          )}
          {!term && courts.length === 0 && <p className="muted small fc-pick-empty">輸入名稱，搜尋你常去的球場</p>}
        </div>
        <button className="btn btn-ghost btn-block" onClick={onClose} disabled={busy}>取消</button>
      </div>
    </div>
  )
}
