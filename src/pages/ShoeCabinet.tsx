import { useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { SHOE_BRANDS, prepareShoePhoto, suggestModels } from '../lib/shoes'
import type { ShoePhoto } from '../lib/shoes'
import type { Shoe } from '../types'
import { useUI } from '../components/ui'
import { PublicSwitch } from '../components/KeptCards'
import { FigmaCamera, FigmaCheck, FigmaShoe, IconBack, IconLock, IconMore, IconPlus } from '../components/Icons'
/** Shown for a pair without a photo: a generic white sneaker, already cut out. */
import defaultShoe from '../assets/shoe-default.png'

/**
 * 實戰球鞋櫃 (SHOE CABINET): the shoes a player plays in. Brand is picked from chips (or typed under 其他),
 * the model is typed with suggestions from what other players added plus a starter list (lib/shoes.ts),
 * and the photo is the player's own. The 主戰球鞋 (default) is shown first.
 */
export function ShoeCabinet() {
  const { db } = useStore()
  const nav = useNavigate()
  /** null: closed; 'new': adding; a shoe: editing it. */
  const [editing, setEditing] = useState<Shoe | 'new' | null>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)

  const main = db.shoes.find((s) => s.isDefault)
  const rest = db.shoes.filter((s) => s !== main)

  return (
    <div className="set-page">
      <header className="gmap-head set-head">
        <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/me'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">SHOE CABINET</span>
          <span className="gmap-sub">實戰球鞋櫃</span>
        </h1>
      </header>

      <div className="page pl-body">
        {main ? (
          <section className="pl-main" aria-labelledby="sh-default">
            <h2 id="sh-default" className="set-label">主戰球鞋</h2>
            <ShoeCard s={main} big onMenu={() => setMenuFor(main.id)} />
          </section>
        ) : (
          <div className="pl-main pl-empty">
            <FigmaShoe width={44} height={44} />
            <p>球鞋櫃還是空的。<br />把你上場穿的鞋拍下來加進來吧！</p>
          </div>
        )}

        {main && <hr className={'pl-rule' + (rest.length ? '' : ' wide-rule')} />}

        {rest.length > 0 && (
          <section className="pl-others" aria-labelledby="sh-others">
            <h2 id="sh-others" className="set-label pl-others-label">其他球鞋</h2>
            <div className="pl-list">
              {rest.map((s) => <ShoeCard key={s.id} s={s} onMenu={() => setMenuFor(s.id)} />)}
            </div>
          </section>
        )}

        <button type="button" className="pl-add" onClick={() => setEditing('new')}>
          新增球鞋 <IconPlus width={34} height={34} strokeWidth={2.4} />
        </button>
      </div>

      {editing && <ShoeSheet shoe={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}

      {menuFor && <ShoeMenu shoeId={menuFor} onClose={() => setMenuFor(null)} onEdit={(s) => { setMenuFor(null); setEditing(s) }} />}
    </div>
  )
}

/**
 * One of your own pairs, opened from 實戰球鞋櫃 or the HOOPER 檔案's 球鞋 tab: 公開在我的 HOOPER 檔案,
 * 設為主戰球鞋, 編輯, 移出球鞋櫃. Looked up in the store, so 公開 shows its new state once saved.
 */
export function ShoeMenu({ shoeId, onClose, onEdit }: { shoeId: string; onClose: () => void; onEdit: (s: Shoe) => void }) {
  const { db, setDefaultShoe, setShoePublic, removeShoe } = useStore()
  const { confirm, toast } = useUI()
  const [busy, setBusy] = useState(false)
  const shoe = db.shoes.find((s) => s.id === shoeId)
  if (!shoe) return null

  const togglePublic = async () => {
    if (busy) return
    setBusy(true)
    const r = await setShoePublic(shoe.id, !shoe.isPublic)
    setBusy(false)
    if (!r.ok) return toast(r.error)
    toast(shoe.isPublic ? '已從 HOOPER 檔案隱藏' : '已公開在你的 HOOPER 檔案')
  }

  const makeDefault = async () => {
    onClose()
    const r = await setDefaultShoe(shoe.id)
    toast(r.ok ? '已設為主戰球鞋' : r.error)
  }

  const remove = async () => {
    onClose()
    if (!(await confirm({ title: `把「${shoe.model}」移出球鞋櫃？`, confirmText: '移除', danger: true }))) return
    const r = await removeShoe(shoe.id)
    if (!r.ok) toast(r.error)
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet glass-sheet" role="dialog" aria-modal="true" aria-labelledby="sh-menu-title" onClick={(e) => e.stopPropagation()}>
        <div className="pf-sheet-head">
          <ShoeImage s={shoe} />
          <div>
            <h2 id="sh-menu-title" className="ellipsis">{shoe.model}</h2>
            <span className="muted small">{shoe.brand}{shoe.isDefault ? ' · 主戰球鞋' : ''}</span>
          </div>
        </div>
        <PublicSwitch on={shoe.isPublic} onToggle={togglePublic} disabled={busy} />
        <div className="stack-8">
          {!shoe.isDefault && (
            <button className="sheet-option" onClick={makeDefault}><b>設為主戰球鞋</b></button>
          )}
          <button className="sheet-option" onClick={() => onEdit(shoe)}><b>編輯</b></button>
          <button className="sheet-option" onClick={remove}><b className="pl-danger">移出球鞋櫃</b></button>
        </div>
      </div>
    </div>
  )
}

/** A pair's photo: the player's own (cut out, or with its background), or the stand-in sneaker. */
export function ShoeImage({ s, className = '' }: { s: Shoe; className?: string }) {
  return s.photoUrl ? (
    <img className={className + ' ' + (s.photoCut ? 'cut' : 'own')} src={s.photoUrl} alt={`${s.brand} ${s.model}`} loading="lazy" />
  ) : (
    <img className={className + ' cut'} src={defaultShoe} alt="" />
  )
}

/** One pair of your own, in 實戰球鞋櫃. Without onMenu it's a still picture (關於 page's example). */
export function ShoeCard({ s, big = false, onMenu }: { s: Shoe; big?: boolean; onMenu?: () => void }) {
  return (
    <article className={'sh-card' + (big ? ' big' : '')}>
      <ShoeImage s={s} className="sh-photo" />
      <div className="sh-text">
        <b>{s.model}</b>
        <span>{s.brand}{!s.isPublic && <em className="cs-tag pf-private-tag"><IconLock width={10} height={10} /> 未公開</em>}</span>
      </div>
      {onMenu && (
        <button type="button" className="pl-more" onClick={onMenu} aria-label={`${s.model} 的選項`}>
          <IconMore />
        </button>
      )}
    </article>
  )
}

const OTHER = '其他'

/** Add a pair (with 公開在我的 HOOPER 檔案, off until turned on), or edit one: photo, brand, model. */
export function ShoeSheet({ shoe, onClose }: { shoe?: Shoe; onClose: () => void }) {
  const { db, addShoe, updateShoe } = useStore()
  const { toast } = useUI()
  const known = (b: string) => SHOE_BRANDS.find((k) => k.toLowerCase() === b.toLowerCase())
  const [brandChip, setBrandChip] = useState<string>(shoe ? (known(shoe.brand) ?? OTHER) : '')
  const [otherBrand, setOtherBrand] = useState(shoe && !known(shoe.brand) ? shoe.brand : '')
  const [model, setModel] = useState(shoe?.model ?? '')
  const [isPublic, setPublic] = useState(false)
  /** undefined: unchanged; null: removed; otherwise a new photo. */
  const [photo, setPhoto] = useState<ShoePhoto | null | undefined>(undefined)
  const [processing, setProcessing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const modelRef = useRef<HTMLInputElement>(null)

  const brand = (brandChip === OTHER ? otherBrand : brandChip).trim()
  const preview = photo === undefined ? shoe?.photoUrl : photo?.dataUrl
  const previewCut = photo === undefined ? !!shoe?.photoCut : !!photo?.cut
  const suggestions = suggestModels(brand, model, db.shoeModels)

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) return setError('請選擇圖片檔')
    setProcessing(true)
    try {
      setPhoto(await prepareShoePhoto(file))
      setError('')
    } catch {
      setError('無法讀取這張照片，換一張試試')
    } finally {
      setProcessing(false)
    }
  }

  const pickBrand = (b: string) => {
    setBrandChip(b)
    setError('')
    if (b !== OTHER) modelRef.current?.focus()
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!brand) return setError('請選擇品牌')
    if ([...brand].length > 24) return setError('品牌名稱最多 24 個字')
    if (!model.trim()) return setError('請輸入型號')
    if ([...model.trim()].length > 40) return setError('型號最多 40 個字')
    setBusy(true)
    setError('')
    const r = shoe
      ? await updateShoe(shoe.id, { brand, model: model.trim(), ...(photo !== undefined ? { photo: photo?.dataUrl ?? null } : {}) })
      : await addShoe({ brand, model: model.trim(), isPublic, ...(photo ? { photo: photo.dataUrl } : {}) })
    setBusy(false)
    if (!r.ok) return setError(r.error)
    toast(shoe ? '已儲存' : isPublic ? '已放進球鞋櫃，並公開在你的 HOOPER 檔案' : '已放進球鞋櫃')
    onClose()
  }

  return (
    <div className="sheet-backdrop" onClick={busy ? undefined : onClose}>
      <form className="sheet glass-sheet sh-sheet" role="dialog" aria-modal="true" aria-labelledby="sh-sheet-title" onClick={(e) => e.stopPropagation()} onSubmit={submit} noValidate>
        <div className="glass-sheet-head">
          <h2 id="sh-sheet-title">{shoe ? '編輯球鞋' : '新增球鞋'}</h2>
          <button type="submit" className="glass-circle glass-ok" disabled={busy || processing || !brand || !model.trim()} aria-label={busy ? '儲存中' : shoe ? '儲存' : '放進球鞋櫃'}>
            <FigmaCheck width={20} height={15} />
          </button>
        </div>

        <div className="sh-pick">
          <button type="button" className="sh-pick-box" onClick={() => fileRef.current?.click()} aria-label={preview ? '更換照片' : '加上照片'}>
            {processing ? (
              <span className="sh-pick-empty">處理照片中…</span>
            ) : preview ? (
              <img className={previewCut ? 'cut' : 'own'} src={preview} alt="" />
            ) : (
              <span className="sh-pick-empty"><FigmaCamera width={30} height={27} /><span>拍下或選一張你的鞋</span><small>也可以上傳去背好的 PNG</small></span>
            )}
          </button>
          {preview && (
            <div className="sh-pick-actions">
              <button type="button" className="glass-chip" onClick={() => fileRef.current?.click()}>更換照片</button>
              <button type="button" className="glass-chip" onClick={() => setPhoto(null)}>移除照片</button>
            </div>
          )}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
        </div>

        <fieldset className="sh-field">
          <legend>品牌</legend>
          <div className="sh-chips">
            {[...SHOE_BRANDS, OTHER].map((b) => (
              <button key={b} type="button" className={'sh-chip' + (brandChip === b ? ' on' : '')} aria-pressed={brandChip === b} onClick={() => pickBrand(b)}>
                {b}
              </button>
            ))}
          </div>
          {brandChip === OTHER && (
            <label className="glass-field">
              <span>品牌</span>
              <input autoFocus placeholder="例如 Rigorer" maxLength={24} value={otherBrand} onChange={(e) => { setOtherBrand(e.target.value); setError('') }} />
            </label>
          )}
        </fieldset>

        <div className="sh-field">
          <label className="glass-field">
            <span>型號</span>
            <input
              ref={modelRef}
              autoComplete="off"
              placeholder={brand ? '例如 Book 2 EP' : '先選品牌'}
              maxLength={40}
              value={model}
              onChange={(e) => { setModel(e.target.value); setError('') }}
            />
          </label>
          {suggestions.length > 0 && (
            <div className="sh-chips sh-suggest" aria-label="型號建議">
              {suggestions.map((m) => (
                <button key={m} type="button" className="sh-chip" onClick={() => setModel(m)}>{m}</button>
              ))}
            </div>
          )}
        </div>

        {!shoe && <PublicSwitch on={isPublic} onToggle={() => setPublic((v) => !v)} />}

        {error && <p className="pl-error" role="alert">{error}</p>}
      </form>
    </div>
  )
}
