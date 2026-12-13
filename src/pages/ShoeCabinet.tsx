import { useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { SHOE_BRANDS, prepareShoePhoto, suggestModels } from '../lib/shoes'
import type { ShoePhoto } from '../lib/shoes'
import type { Shoe } from '../types'
import { useUI } from '../components/ui'
import { FigmaCamera, FigmaShoe, IconBack, IconMore, IconPlus } from '../components/Icons'
/** Shown for a pair without a photo: a generic white sneaker, already cut out. */
import defaultShoe from '../assets/shoe-default.png'

/**
 * 實戰球鞋櫃 (SHOE CABINET): the shoes a player plays in. Brand is picked from chips (or typed under 其他),
 * the model is typed with suggestions from what other players added plus a starter list (lib/shoes.ts),
 * and the photo is the player's own. The 主戰球鞋 (default) is shown first.
 */
export function ShoeCabinet() {
  const { db, setDefaultShoe, removeShoe, updateMe } = useStore()
  const me = useMe()
  const { confirm, toast } = useUI()
  const nav = useNavigate()
  /** null: closed; 'new': adding; a shoe: editing it. */
  const [editing, setEditing] = useState<Shoe | 'new' | null>(null)
  const [menuFor, setMenuFor] = useState<Shoe | null>(null)

  const main = db.shoes.find((s) => s.isDefault)
  const rest = db.shoes.filter((s) => s !== main)

  const makeDefault = async (s: Shoe) => {
    setMenuFor(null)
    const r = await setDefaultShoe(s.id)
    toast(r.ok ? '已設為主戰球鞋' : r.error)
  }

  const toggleShow = async () => {
    const r = await updateMe({ showShoes: !me.showShoes })
    toast(r.ok ? (me.showShoes ? '球鞋櫃已隱藏，別人看不到' : '球鞋櫃會顯示在個人檔案') : r.error)
  }

  const remove = async (s: Shoe) => {
    setMenuFor(null)
    if (!(await confirm({ title: `把「${s.model}」移出球鞋櫃？`, confirmText: '移除', danger: true }))) return
    const r = await removeShoe(s.id)
    if (!r.ok) toast(r.error)
  }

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
            <div className="sh-label-row">
              <h2 id="sh-default" className="set-label">主戰球鞋</h2>
              <label className="sh-show">
                顯示在個人檔案
                <button type="button" role="switch" aria-checked={me.showShoes} className={'toggle' + (me.showShoes ? ' on' : '')} onClick={toggleShow}>
                  <i />
                </button>
              </label>
            </div>
            <ShoeCard s={main} big onMenu={() => setMenuFor(main)} />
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
              {rest.map((s) => <ShoeCard key={s.id} s={s} onMenu={() => setMenuFor(s)} />)}
            </div>
          </section>
        )}

        <button type="button" className="pl-add" onClick={() => setEditing('new')}>
          新增球鞋 <IconPlus width={34} height={34} strokeWidth={2.4} />
        </button>
      </div>

      {editing && <ShoeSheet shoe={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}

      {menuFor && (
        <div className="sheet-backdrop" onClick={() => setMenuFor(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sh-menu-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="sh-menu-title" className="ellipsis">{menuFor.model}</h2>
            <div className="stack-8">
              {!menuFor.isDefault && (
                <button className="sheet-option" onClick={() => makeDefault(menuFor)}><b>設為主戰球鞋</b></button>
              )}
              <button className="sheet-option" onClick={() => { setEditing(menuFor); setMenuFor(null) }}><b>編輯</b></button>
              <button className="sheet-option" onClick={() => remove(menuFor)}><b className="pl-danger">移出球鞋櫃</b></button>
            </div>
            <button className="btn btn-ghost btn-block" onClick={() => setMenuFor(null)}>取消</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** One pair. Without onMenu it's read-only (someone else's, on their Hooper Profile). */
export function ShoeCard({ s, big = false, onMenu }: { s: Shoe; big?: boolean; onMenu?: () => void }) {
  return (
    <article className={'sh-card' + (big ? ' big' : '')}>
      {s.photoUrl ? (
        <img className={'sh-photo ' + (s.photoCut ? 'cut' : 'own')} src={s.photoUrl} alt={`${s.brand} ${s.model}`} loading="lazy" />
      ) : (
        <img className="sh-photo cut" src={defaultShoe} alt="" />
      )}
      <div className="sh-text">
        <b>{s.model}</b>
        <span>{s.brand}</span>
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

/** Add a pair, or edit one: photo, brand, model. */
function ShoeSheet({ shoe, onClose }: { shoe?: Shoe; onClose: () => void }) {
  const { db, addShoe, updateShoe } = useStore()
  const { toast } = useUI()
  const known = (b: string) => SHOE_BRANDS.find((k) => k.toLowerCase() === b.toLowerCase())
  const [brandChip, setBrandChip] = useState<string>(shoe ? (known(shoe.brand) ?? OTHER) : '')
  const [otherBrand, setOtherBrand] = useState(shoe && !known(shoe.brand) ? shoe.brand : '')
  const [model, setModel] = useState(shoe?.model ?? '')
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
      : await addShoe({ brand, model: model.trim(), ...(photo ? { photo: photo.dataUrl } : {}) })
    setBusy(false)
    if (!r.ok) return setError(r.error)
    toast(shoe ? '已儲存' : '已放進球鞋櫃')
    onClose()
  }

  return (
    <div className="sheet-backdrop" onClick={busy ? undefined : onClose}>
      <form className="sheet sh-sheet" role="dialog" aria-modal="true" aria-labelledby="sh-sheet-title" onClick={(e) => e.stopPropagation()} onSubmit={submit} noValidate>
        <h2 id="sh-sheet-title">{shoe ? '編輯球鞋' : '新增球鞋'}</h2>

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
              <button type="button" className="btn btn-small btn-ghost" onClick={() => fileRef.current?.click()}>更換照片</button>
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setPhoto(null)}>移除照片</button>
            </div>
          )}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
        </div>

        <fieldset className="field sh-field">
          <legend>品牌</legend>
          <div className="sh-chips">
            {[...SHOE_BRANDS, OTHER].map((b) => (
              <button key={b} type="button" className={'sh-chip' + (brandChip === b ? ' on' : '')} aria-pressed={brandChip === b} onClick={() => pickBrand(b)}>
                {b}
              </button>
            ))}
          </div>
          {brandChip === OTHER && (
            <input autoFocus aria-label="品牌名稱" placeholder="輸入品牌，例如 Rigorer" maxLength={24} value={otherBrand} onChange={(e) => { setOtherBrand(e.target.value); setError('') }} />
          )}
        </fieldset>

        <div className="field sh-field">
          <label htmlFor="sh-model">型號</label>
          <input
            id="sh-model"
            ref={modelRef}
            autoComplete="off"
            placeholder={brand ? '例如 Book 2 EP' : '先選品牌'}
            maxLength={40}
            value={model}
            onChange={(e) => { setModel(e.target.value); setError('') }}
          />
          {suggestions.length > 0 && (
            <div className="sh-chips sh-suggest" aria-label="型號建議">
              {suggestions.map((m) => (
                <button key={m} type="button" className="sh-chip" onClick={() => setModel(m)}>{m}</button>
              ))}
            </div>
          )}
        </div>

        {error && <p className="pl-error" role="alert">{error}</p>}
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>取消</button>
          <button type="submit" className="btn btn-primary" disabled={busy || processing || !brand || !model.trim()}>{busy ? '儲存中…' : shoe ? '儲存' : '放進球鞋櫃'}</button>
        </div>
      </form>
    </div>
  )
}
