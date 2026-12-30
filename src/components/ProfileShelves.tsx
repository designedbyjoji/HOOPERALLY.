import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { MAX_CARDS } from '../lib/playerCard'
import { apiUrl } from '../lib/native'
import type { KeptCard, Playlist, Shoe } from '../types'
import { OtherCardViewer, OwnCardViewer } from './KeptCards'
import { ShoeImage, ShoeMenu, ShoeSheet } from '../pages/ShoeCabinet'
import { PlaylistAddSheet, PlaylistMenu, PlaylistSheetHead } from '../pages/Playlists'
import { FigmaPlaylist, FigmaShoe, IconLock, IconMusic, IconPlayerCard, IconPlus } from './Icons'

type Tab = 'cards' | 'shoes' | 'playlists'

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: 'cards', label: '球員卡', icon: <IconPlayerCard width={20} height={27} /> },
  { id: 'shoes', label: '球鞋', icon: <FigmaShoe width={34} height={34} /> },
  { id: 'playlists', label: '歌單', icon: <FigmaPlaylist width={30} height={30} /> },
]

/** Router state for a link to /me: the tab to open, and whether to start adding a playlist. */
export interface ShelfLink {
  shelf: Tab
  add?: boolean
}

/** The tab chosen last, so coming back to a profile (from a card, a pair…) opens the same one. */
let lastTab: Tab = 'cards'

const order = (t: Tab) => TABS.findIndex((x) => x.id === t)

/**
 * 球員卡 · 球鞋 · 歌單: three icons, and the chosen one's grid under them. Switching slides the new grid in
 * from the side of the icon picked (from the right when moving right), as the icons cross-fade.
 */
function Shelves({ children }: { children: (tab: Tab) => ReactNode }) {
  const [tab, setTab] = useState<Tab>(lastTab)
  /** which way the grid slides in: none on first show */
  const [dir, setDir] = useState<'' | 'from-right' | 'from-left'>('')
  const pick = (t: Tab) => {
    if (t === tab) return
    setDir(order(t) > order(tab) ? 'from-right' : 'from-left')
    lastTab = t
    setTab(t)
  }
  return (
    <section className="pf-shelves">
      <div className="pf-tabs" role="tablist" aria-label="個人檔案內容">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`pf-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="pf-panel"
            className={'pf-tab' + (tab === t.id ? ' on' : '')}
            onClick={() => pick(t.id)}
            aria-label={t.label}
          >
            {t.icon}
          </button>
        ))}
      </div>
      <div className="pf-panel" id="pf-panel" role="tabpanel" aria-labelledby={`pf-tab-${tab}`}>
        <div key={tab} className={'pf-slide ' + dir}>
          {children(tab)}
        </div>
      </div>
    </section>
  )
}

/** Not shown to other players yet: a lock in the corner (the tile itself is dimmed by CSS). */
const Lock = () => (
  <span className="pf-lock" aria-label="未公開">
    <IconLock width={12} height={12} strokeWidth={2.6} />
  </span>
)

function CardTile({ c, own, onOpen }: { c: KeptCard; own?: boolean; onOpen: () => void }) {
  const hiddenFromOthers = own && (!c.isPublic || c.hidden)
  return (
    <button type="button" className={'pf-tile pf-card' + (hiddenFromOthers ? ' private' : '')} onClick={onOpen} aria-label={`${c.name || '未命名'}，查看球員卡${hiddenFromOthers ? '（未公開）' : ''}`}>
      <img src={c.front} alt="" loading="lazy" />
      {hiddenFromOthers && <Lock />}
    </button>
  )
}

function ShoeTile({ s, own, onOpen }: { s: Shoe; own?: boolean; onOpen: () => void }) {
  const hiddenFromOthers = own && !s.isPublic
  return (
    <button type="button" className={'pf-tile pf-shoe' + (hiddenFromOthers ? ' private' : '')} onClick={onOpen} aria-label={`${s.brand} ${s.model}${hiddenFromOthers ? '（未公開）' : ''}`}>
      <ShoeImage s={s} />
      {hiddenFromOthers && <Lock />}
    </button>
  )
}

function PlaylistTile({ p, own, onOpen }: { p: Playlist; own?: boolean; onOpen: () => void }) {
  const hiddenFromOthers = own && !p.isPublic
  return (
    <button type="button" className={'pf-tile pf-playlist' + (hiddenFromOthers ? ' private' : '')} onClick={onOpen} aria-label={`${p.title}${hiddenFromOthers ? '（未公開）' : ''}`}>
      {p.coverUrl ? <img src={p.coverUrl} alt="" loading="lazy" /> : <span className="pf-cover-empty"><IconMusic width={30} height={30} /></span>}
      {hiddenFromOthers && <Lock />}
    </button>
  )
}

/** The last tile of your own grid: add one more. */
function AddTile({ label, to, onClick, kind }: { label: string; to?: string; onClick?: () => void; kind: Tab }) {
  const cls = `pf-tile pf-add pf-add-${kind}`
  const inner = <IconPlus width={40} height={40} strokeWidth={2.2} />
  return to ? <Link to={to} className={cls} aria-label={label}>{inner}</Link> : <button type="button" className={cls} onClick={onClick} aria-label={label}>{inner}</button>
}

/**
 * Your own HOOPER 檔案: every card, pair and playlist, those not shown to others dimmed with a lock.
 * Tapping one opens it with 公開在我的 HOOPER 檔案 and the rest of what you can do with it; the last tile adds one.
 * A link here may ask for the 歌單 tab, and for 新增歌單 to be open (Home's 新增歌單): see ShelfLink.
 */
export function MyShelves() {
  const { db } = useStore()
  const nav = useNavigate()
  const { state } = useLocation() as { state: ShelfLink | null }
  // before the tabs below are first drawn, so they open on it
  const [asked] = useState(() => {
    if (state?.shelf) lastTab = state.shelf
    return state
  })
  // once only: coming back here later must not open it again
  useEffect(() => {
    if (asked?.shelf) nav('/me', { replace: true, state: null })
  }, [asked, nav])
  const cards = db.cards ?? []
  const [card, setCard] = useState<string | null>(null)
  const [shoe, setShoe] = useState<string | null>(null)
  const [editingShoe, setEditingShoe] = useState<Shoe | 'new' | null>(null)
  const [playlist, setPlaylist] = useState<string | null>(null)
  const [addingPlaylist, setAddingPlaylist] = useState(!!asked?.add)

  return (
    <>
      <Shelves>
        {(tab) =>
          tab === 'cards' ? (
            <div className="pf-grid pf-grid-cards">
              {cards.map((c) => <CardTile key={c.id} c={c} own onOpen={() => setCard(c.id)} />)}
              {cards.length < MAX_CARDS && <AddTile kind="cards" label="製作新球員卡" to="/card" />}
            </div>
          ) : tab === 'shoes' ? (
            <div className="pf-grid pf-grid-shoes">
              {db.shoes.map((s) => <ShoeTile key={s.id} s={s} own onOpen={() => setShoe(s.id)} />)}
              <AddTile kind="shoes" label="新增球鞋" onClick={() => setEditingShoe('new')} />
            </div>
          ) : (
            <div className="pf-grid pf-grid-playlists">
              {db.playlists.map((p) => <PlaylistTile key={p.id} p={p} own onOpen={() => setPlaylist(p.id)} />)}
              <AddTile kind="playlists" label="新增歌單" onClick={() => setAddingPlaylist(true)} />
            </div>
          )
        }
      </Shelves>

      {card && <OwnCardViewer cardId={card} onClose={() => setCard(null)} />}
      {shoe && <ShoeMenu shoeId={shoe} onClose={() => setShoe(null)} onEdit={(s) => { setShoe(null); setEditingShoe(s) }} />}
      {editingShoe && <ShoeSheet shoe={editingShoe === 'new' ? undefined : editingShoe} onClose={() => setEditingShoe(null)} />}
      {playlist && <PlaylistMenu playlistId={playlist} onClose={() => setPlaylist(null)} />}
      {addingPlaylist && <PlaylistAddSheet onClose={() => setAddingPlaylist(false)} />}
    </>
  )
}

export interface Shown {
  cards: KeptCard[]
  shoes: Shoe[]
  playlists: Playlist[]
}

/**
 * Another player's public cards, pairs and playlists (api/profile.ts), fetched when the profile opens.
 * null until they arrive: the profile shows its skeleton till then.
 */
export function usePlayerShown(userId: string | undefined): Shown | null {
  // tagged with whose they are, so moving to another profile never shows the previous player's
  const [loaded, setLoaded] = useState<{ userId: string; shown: Shown } | null>(null)
  useEffect(() => {
    if (!userId) return
    let live = true
    const none: Shown = { cards: [], shoes: [], playlists: [] }
    fetch(apiUrl(`/api/profile?user=${encodeURIComponent(userId)}`), { credentials: 'same-origin' })
      .then((r) => (r.ok ? (r.json() as Promise<Shown>) : none))
      .then((d) => live && setLoaded({ userId, shown: d }))
      .catch(() => live && setLoaded({ userId, shown: none }))
    return () => { live = false }
  }, [userId])
  return loaded && loaded.userId === userId ? loaded.shown : null
}

/** Another player's HOOPER 檔案: only the cards, pairs and playlists they made public. */
export function PlayerShelves({ shown, name }: { shown: Shown | null; name: string }) {
  const [card, setCard] = useState<KeptCard | null>(null)
  const [shoe, setShoe] = useState<Shoe | null>(null)
  const [playlist, setPlaylist] = useState<Playlist | null>(null)

  const empty = (what: string) => (shown ? <p className="pf-empty">{name} 還沒有公開{what}</p> : <p className="pf-empty">載入中…</p>)

  return (
    <>
      <Shelves>
        {(tab) =>
          tab === 'cards' ? (
            shown?.cards.length ? (
              <div className="pf-grid pf-grid-cards">{shown.cards.map((c) => <CardTile key={c.id} c={c} onOpen={() => setCard(c)} />)}</div>
            ) : empty('球員卡')
          ) : tab === 'shoes' ? (
            shown?.shoes.length ? (
              <div className="pf-grid pf-grid-shoes">{shown.shoes.map((s) => <ShoeTile key={s.id} s={s} onOpen={() => setShoe(s)} />)}</div>
            ) : empty('球鞋')
          ) : shown?.playlists.length ? (
            <div className="pf-grid pf-grid-playlists">{shown.playlists.map((p) => <PlaylistTile key={p.id} p={p} onOpen={() => setPlaylist(p)} />)}</div>
          ) : empty('歌單')
        }
      </Shelves>

      {card && <OtherCardViewer card={card} onClose={() => setCard(null)} />}
      {shoe && (
        <ViewSheet onClose={() => setShoe(null)}>
          <ShoeImage s={shoe} className="pf-sheet-shoe" />
          <div className="pf-sheet-text">
            <h2 id="pf-view-title">{shoe.model}</h2>
            <span className="muted small">{shoe.brand}{shoe.isDefault ? ' · 主戰球鞋' : ''}</span>
          </div>
        </ViewSheet>
      )}
      {playlist && (
        <ViewSheet onClose={() => setPlaylist(null)}>
          <PlaylistSheetHead p={playlist} titleId="pf-view-title" />
        </ViewSheet>
      )}
    </>
  )
}

/** Someone else's pair or playlist, opened: what it is, and 關閉. */
function ViewSheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="pf-view-title" onClick={(e) => e.stopPropagation()}>
        {children}
        <button className="btn btn-ghost btn-block" onClick={onClose}>關閉</button>
      </div>
    </div>
  )
}
