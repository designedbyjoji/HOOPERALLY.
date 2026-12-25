import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { MUSIC_SERVICE } from '../lib/playlists'
import type { Playlist } from '../types'
import { useUI } from '../components/ui'
import { PublicSwitch } from '../components/KeptCards'
import { IconArrowUpRight, IconBack, IconLock, IconMore, IconMusic, IconPlus } from '../components/Icons'

/**
 * 球局歌單 (GAME PLAYLISTS): playlists / albums the user imported by pasting a share link from
 * Spotify, Apple Music or YouTube Music. No login to those services: the server reads the title and
 * cover from their public oEmbed or page meta tags (api/_lib/music.ts).
 * The default one is shown first, and on Home.
 */
export function Playlists() {
  const { db } = useStore()
  const nav = useNavigate()
  const [adding, setAdding] = useState(false)
  const [menuFor, setMenuFor] = useState<string | null>(null)

  const main = db.playlists.find((p) => p.isDefault)
  const rest = db.playlists.filter((p) => p !== main)

  return (
    <div className="set-page">
      <header className="gmap-head set-head">
        <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/me'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">GAME PLAYLISTS</span>
          <span className="gmap-sub">球局歌單</span>
        </h1>
      </header>

      <div className="page pl-body">
        {main ? (
          <section className="pl-main" aria-labelledby="pl-default">
            <h2 id="pl-default" className="set-label">預設歌單</h2>
            <PlaylistCard p={main} big onMenu={() => setMenuFor(main.id)} />
          </section>
        ) : (
          <div className="pl-main pl-empty">
            <IconMusic width={34} height={34} />
            <p>還沒有歌單。<br />在 Spotify、Apple Music 或 YouTube Music 打開歌單，點「分享 → 複製連結」，再貼到這裡。</p>
          </div>
        )}

        {main && <hr className={'pl-rule' + (rest.length ? '' : ' wide-rule')} />}

        {rest.length > 0 && (
          <section className="pl-others" aria-labelledby="pl-others">
            <h2 id="pl-others" className="set-label pl-others-label">已加入歌單</h2>
            <div className="pl-list">
              {rest.map((p) => <PlaylistCard key={p.id} p={p} onMenu={() => setMenuFor(p.id)} />)}
            </div>
          </section>
        )}

        <button type="button" className="pl-add" onClick={() => setAdding(true)}>
          新增歌單 <IconPlus width={34} height={34} strokeWidth={2.4} />
        </button>
      </div>

      {adding && <PlaylistAddSheet onClose={() => setAdding(false)} />}

      {menuFor && <PlaylistMenu playlistId={menuFor} onClose={() => setMenuFor(null)} />}
    </div>
  )
}

/**
 * One of your own playlists, opened from 球局歌單 or the HOOPER 檔案's 歌單 tab: open it in its service,
 * 公開在我的 HOOPER 檔案, 設為預設歌單, 移除. Looked up in the store, so 公開 shows its new state once saved.
 */
export function PlaylistMenu({ playlistId, onClose }: { playlistId: string; onClose: () => void }) {
  const { db, setDefaultPlaylist, setPlaylistPublic, removePlaylist } = useStore()
  const { confirm, toast } = useUI()
  const [busy, setBusy] = useState(false)
  const p = db.playlists.find((x) => x.id === playlistId)
  if (!p) return null

  const togglePublic = async () => {
    if (busy) return
    setBusy(true)
    const r = await setPlaylistPublic(p.id, !p.isPublic)
    setBusy(false)
    if (!r.ok) return toast(r.error)
    toast(p.isPublic ? '已從 HOOPER 檔案隱藏' : '已公開在你的 HOOPER 檔案')
  }

  const makeDefault = async () => {
    onClose()
    const r = await setDefaultPlaylist(p.id)
    toast(r.ok ? '已設為預設歌單' : r.error)
  }

  const remove = async () => {
    onClose()
    if (!(await confirm({ title: `移除「${p.title}」？`, message: '只會從球局歌單移除，不會影響原本的歌單。', confirmText: '移除', danger: true }))) return
    const r = await removePlaylist(p.id)
    if (!r.ok) toast(r.error)
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="pl-menu-title" onClick={(e) => e.stopPropagation()}>
        <PlaylistSheetHead p={p} titleId="pl-menu-title" />
        <PublicSwitch on={p.isPublic} onToggle={togglePublic} disabled={busy} />
        <div className="stack-8">
          {!p.isDefault && (
            <button className="sheet-option" onClick={makeDefault}><b>設為預設歌單</b></button>
          )}
          <button className="sheet-option" onClick={remove}><b className="pl-danger">移除歌單</b></button>
        </div>
        <button className="btn btn-ghost btn-block" onClick={onClose}>取消</button>
      </div>
    </div>
  )
}

/** The top of a playlist's sheet: cover, title, service, and the button that opens it there. */
export function PlaylistSheetHead({ p, titleId }: { p: Playlist; titleId: string }) {
  const service = MUSIC_SERVICE[p.service]
  return (
    <>
      <div className="pf-sheet-head">
        {p.coverUrl ? <img className="pf-sheet-cover" src={p.coverUrl} alt="" /> : <span className="pf-sheet-cover pl-cover-empty"><IconMusic width={26} height={26} /></span>}
        <div>
          <h2 id={titleId} className="ellipsis">{p.title}</h2>
          <span className="muted small">{service.name}{p.kind === 'album' ? ' · 專輯' : ''}{p.isDefault ? ' · 預設歌單' : ''}</span>
        </div>
      </div>
      <a className={'spotify-btn pf-sheet-open ' + service.className} href={p.url} target="_blank" rel="noreferrer">
        在 {service.name} 打開 <IconArrowUpRight width={14} height={14} />
      </a>
    </>
  )
}

function PlaylistCard({ p, big = false, onMenu }: { p: Playlist; big?: boolean; onMenu: () => void }) {
  return (
    <article className={'pl-card' + (big ? ' big' : '')}>
      {p.coverUrl ? (
        <img className="pl-cover" src={p.coverUrl} alt="" loading="lazy" />
      ) : (
        <span className="pl-cover pl-cover-empty"><IconMusic width={big ? 40 : 26} height={big ? 40 : 26} /></span>
      )}
      <div className="pl-text">
        <b>{p.title}</b>
        <span>{MUSIC_SERVICE[p.service].name}{p.kind === 'album' ? ' · 專輯' : ''}{!p.isPublic && <em className="cs-tag pf-private-tag"><IconLock width={10} height={10} /> 未公開</em>}</span>
      </div>
      <button type="button" className="pl-more" onClick={onMenu} aria-label={`${p.title} 的選項`}>
        <IconMore />
      </button>
      <a className={'spotify-btn pl-open ' + MUSIC_SERVICE[p.service].className} href={p.url} target="_blank" rel="noreferrer">
        在 {MUSIC_SERVICE[p.service].name} 打開 <IconArrowUpRight width={14} height={14} />
      </a>
    </article>
  )
}

/** 新增歌單: paste a link, with 公開在我的 HOOPER 檔案 (off until turned on). */
export function PlaylistAddSheet({ onClose }: { onClose: () => void }) {
  const { addPlaylist } = useStore()
  const { toast } = useUI()
  const [url, setUrl] = useState('')
  const [isPublic, setPublic] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!url.trim() || busy) return
    setBusy(true)
    setError('')
    const r = await addPlaylist(url, isPublic)
    setBusy(false)
    if (r.ok) {
      toast(isPublic ? '已加入歌單，並公開在你的 HOOPER 檔案' : '已加入歌單')
      onClose()
    } else {
      setError(r.error)
    }
  }

  // Browsers only allow reading the clipboard on a tap, and some refuse; then the user pastes by hand.
  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (text) {
        setUrl(text.trim())
        setError('')
      }
    } catch {
      setError('無法讀取剪貼簿，請長按輸入框貼上')
    }
  }

  return (
    <div className="sheet-backdrop" onClick={busy ? undefined : onClose}>
      <form className="sheet" role="dialog" aria-modal="true" aria-labelledby="pl-add-title" onClick={(e) => e.stopPropagation()} onSubmit={submit} noValidate>
        <h2 id="pl-add-title">新增歌單</h2>
        <p className="muted small pl-hint">在 Spotify、Apple Music 或 YouTube Music 打開歌單或專輯，點「分享 → 複製連結」，再貼到下面。歌單需設為公開。</p>
        <div className="field">
          <div className="pl-input">
            <input
              type="url"
              inputMode="url"
              autoFocus
              autoComplete="off"
              aria-label="歌單連結"
              placeholder="貼上歌單連結"
              value={url}
              onChange={(e) => { setUrl(e.target.value); setError('') }}
              aria-invalid={!!error}
              aria-describedby={error ? 'pl-add-error' : undefined}
            />
            {'clipboard' in navigator && 'readText' in navigator.clipboard && (
              <button type="button" className="btn btn-small btn-ghost" onClick={paste}>貼上</button>
            )}
          </div>
        </div>
        <PublicSwitch on={isPublic} onToggle={() => setPublic((v) => !v)} />
        {error && <p id="pl-add-error" className="pl-error" role="alert">{error}</p>}
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>取消</button>
          <button type="submit" className="btn btn-primary" disabled={!url.trim() || busy}>{busy ? '匯入中…' : '匯入'}</button>
        </div>
      </form>
    </div>
  )
}
