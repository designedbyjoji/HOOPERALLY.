import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLightChrome, useUI } from '../components/ui'
import { AvatarCropper } from '../components/AvatarCropper'
import { IconBack, IconSend } from '../components/Icons'
import { ShareOutMenu } from '../components/ShareGame'
import {
  CARD_H, CARD_W, COLOR_PRESETS, PHOTO_ASPECT, PORTRAIT_ASPECT, SAMPLE, SAMPLE_PICS, STAT_COLUMNS,
  cardFile, cardFiles, clearCard, renderCardStory, loadAssets, loadCard, loadCardFonts, readLogo, renderSide, saveCard,
} from '../lib/playerCard'
import type { CardAssets, CardData, CardStats } from '../lib/playerCard'

/**
 * 球員卡生成器 (HOOPER CARD): a trading card of yourself, front (action photo, logo, name) and back
 * (portrait, team, number, 個人簡介, a season's stats), in up to three team colours.
 * 正 / 反 flips the card; 編輯卡片 opens the editor; 儲存卡片 saves both sides as images.
 * The card and its photos stay on this device (IndexedDB), never uploaded.
 */

type Side = 'front' | 'back'
type Slot = 'photo' | 'portrait' | 'logo'
type Tab = 'look' | 'info' | 'stats'

/** 編輯卡片 is split in three, so none of it is a long scroll away from the preview */
const TABS: { id: Tab; label: string }[] = [
  { id: 'look', label: '照片・顏色' },
  { id: 'info', label: '資料・簡介' },
  { id: 'stats', label: '數據' },
]

export function PlayerCard() {
  useLightChrome()
  const nav = useNavigate()
  const { toast } = useUI()
  const [card, setCard] = useState<CardData>(SAMPLE)
  const [loaded, setLoaded] = useState(false)
  const [side, setSide] = useState<Side>('front')
  const [editing, setEditing] = useState(false)
  // 分享: the side shown when the share button was tapped
  const [sharing, setSharing] = useState<Side | null>(null)
  const assets = useAssets(card)
  // wide screens: the card on the left, the editor always open on the right
  const wide = useWide()

  useEffect(() => {
    let live = true
    loadCard().then((c) => {
      if (!live) return
      setCard(c)
      setLoaded(true)
    })
    return () => { live = false }
  }, [])

  // kept a moment after the last change, not on every keystroke
  useEffect(() => {
    if (!loaded) return
    const t = setTimeout(() => saveCard(card).catch(() => toast('無法儲存在這台裝置，關閉頁面後卡片會消失')), 400)
    return () => clearTimeout(t)
  }, [card, loaded, toast])

  const save = async () => {
    if (!assets) return
    let files: File[]
    try {
      files = cardFiles(card, assets)
    } catch {
      toast('卡片圖片產生失敗，請再試一次')
      return
    }
    // phones: the share menu has 儲存影像; computers: download both files
    const phone = matchMedia('(pointer: coarse)').matches
    if (phone && navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files })
        return
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
      }
    }
    for (const f of files) {
      const url = URL.createObjectURL(f)
      const a = document.createElement('a')
      a.href = url
      a.download = f.name
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 4000)
    }
    toast('已儲存卡片正反兩面')
  }

  const sample = card.photo === null && card.portrait === null && card.name === SAMPLE.name

  return (
    <div className="hc-page">
      <header className="gmap-head light hc-head">
        <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">HOOPER CARD</span>
          <span className="gmap-sub">球員卡生成器</span>
        </h1>
        <button type="button" className="gmap-back share-btn" onClick={() => setSharing(side)} disabled={!assets} aria-label={`分享自製球員卡${side === 'front' ? '正面' : '反面'}`}>
          <IconSend width={26} height={26} />
        </button>
      </header>

      <div className={'hc-body' + (wide ? ' wide' : '')}>
        <div className="hc-stage">
        <div className="hc-toggle" role="tablist" aria-label="卡片正反面">
          <span className={'hc-toggle-knob' + (side === 'back' ? ' back' : '')} aria-hidden />
          <button type="button" role="tab" aria-selected={side === 'front'} onClick={() => setSide('front')}>正</button>
          <button type="button" role="tab" aria-selected={side === 'back'} onClick={() => setSide('back')}>反</button>
        </div>

        <button
          type="button"
          className={'hc-flip' + (side === 'back' ? ' back' : '')}
          onClick={() => setSide((s) => (s === 'front' ? 'back' : 'front'))}
          aria-label={side === 'front' ? '球員卡正面，點一下翻到反面' : '球員卡反面，點一下翻到正面'}
        >
          <span className="hc-flip-inner">
            <CardCanvas className="hc-face" side="front" card={card} assets={assets} scale={2} />
            <CardCanvas className="hc-face hc-face-back" side="back" card={card} assets={assets} scale={2} />
          </span>
        </button>

        <div className="hc-actions">
          {!wide && <button type="button" className="hc-btn" onClick={() => setEditing(true)}>編輯卡片</button>}
          <button type="button" className="hc-btn" onClick={save} disabled={!assets}>
            <span className="hc-dl" aria-hidden>
              <svg width="14" height="14" viewBox="0 0 14 14"><path d="M7 1.5v9M3 7l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
            儲存卡片
          </button>
        </div>

        {sample && <p className="hc-note">這是範例卡：{wide ? '在右邊' : '按「編輯卡片」'}換上你的照片、球隊與數據。</p>}
        <p className="hc-note hc-privacy">
          照片與資料只存在這台裝置，不會上傳到 HOOPERALLY.，我們不會使用你的肖像或個人資料。
          <a href="/privacy.html" target="_blank" rel="noreferrer">隱私權政策</a>
        </p>
        </div>

        {wide && <Editor inline card={card} setCard={setCard} assets={assets} onClose={() => undefined} />}
      </div>

      {sharing && assets && <CardShareMenu card={card} assets={assets} side={sharing} onClose={() => setSharing(null)} />}

      {editing && !wide && <Editor card={card} setCard={setCard} assets={assets} onClose={() => setEditing(false)} />}
    </div>
  )
}

/** The card's pictures, reloaded as they change; null until the first are ready. Also redraws once fonts arrive. */
function useAssets(card: CardData): CardAssets | null {
  const [assets, setAssets] = useState<CardAssets | null>(null)
  useEffect(() => {
    let live = true
    loadAssets(card).then((a) => live && setAssets(a))
    return () => { live = false }
    // only the pictures matter here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.photo, card.portrait, card.logo])
  const [, setFonts] = useState(0)
  useEffect(() => {
    let live = true
    loadCardFonts(card).then(() => live && setFonts((n) => n + 1))
    return () => { live = false }
  }, [card])
  return assets
}

function CardCanvas({ side, card, assets, scale, className }: { side: Side; card: CardData; assets: CardAssets | null; scale: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  // redrawn on every render: cheap, and it picks up fonts that finished loading
  useEffect(() => {
    if (ref.current && assets) renderSide(ref.current, side, card, assets, scale)
  })
  return <canvas ref={ref} className={className} width={CARD_W * scale} height={CARD_H * scale} aria-hidden />
}

/**
 * 分享球員卡: the side that was showing, as a picture (LINE, Instagram 訊息, 分享到…) or as a
 * 限時動態 image. Both are made when the menu opens: the phone's share menu must open straight from a tap.
 */
function CardShareMenu({ card, assets, side, onClose }: { card: CardData; assets: CardAssets; side: Side; onClose: () => void }) {
  const [image, setImage] = useState<File | null>(null)
  const [story, setStory] = useState<File | null>(null)
  useEffect(() => {
    let live = true
    // a frame first, so the menu shows before the drawing holds up the page
    const t = setTimeout(() => {
      if (!live) return
      try {
        setImage(cardFile(card, assets, side))
      } catch {
        /* the other options still work */
      }
      renderCardStory(card, assets, side).then((f) => live && setStory(f), () => undefined)
    }, 30)
    return () => { live = false; clearTimeout(t) }
  }, [card, assets, side])
  const name = card.name.trim() || '我'
  return (
    <ShareOutMenu
      heading={`分享自製球員卡${side === 'front' ? '正面' : '反面'}`}
      title={`${name} 的 HOOPER CARD`}
      text={`${name} 的 HOOPER CARD — HOOPERALLY. 球員卡生成器`}
      story={story}
      image={image}
      onClose={onClose}
    />
  )
}

const WIDE = '(min-width: 1100px)'

function useWide(): boolean {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches)
  useEffect(() => {
    const mq = matchMedia(WIDE)
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

/* ---------- 編輯卡片 ---------- */

/** A sheet over the card on phones; on wide screens (`inline`) a panel beside it, always open. */
function Editor({ card, setCard, assets, onClose, inline = false }: {
  inline?: boolean
  card: CardData
  setCard: (fn: (c: CardData) => CardData) => void
  assets: CardAssets | null
  onClose: () => void
}) {
  const { toast, confirm } = useUI()
  const [cropping, setCropping] = useState<{ slot: 'photo' | 'portrait'; file: File } | null>(null)
  const [asking, setAsking] = useState<Slot | null>(null)
  const [tab, setTab] = useState<Tab>('look')
  const inputs = { photo: useRef<HTMLInputElement>(null), portrait: useRef<HTMLInputElement>(null), logo: useRef<HTMLInputElement>(null) }

  const set = <K extends keyof CardData>(k: K, v: CardData[K]) => setCard((c) => ({ ...c, [k]: v }))
  const setStat = (k: keyof CardStats, v: string) => setCard((c) => ({ ...c, stats: { ...c.stats, [k]: v } }))
  const setColor = (i: number, v: string) => setCard((c) => ({ ...c, colors: c.colors.map((x, j) => (j === i ? v : x)) as CardData['colors'] }))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !inline && !cropping && !asking && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, cropping, asking, inline])

  /** The first photo asks for consent; the file picker opens from that same tap. */
  const upload = (slot: Slot) => {
    if (!card.consent && slot !== 'logo') return setAsking(slot)
    inputs[slot].current?.click()
  }
  const agree = () => {
    const slot = asking
    set('consent', true)
    setAsking(null)
    if (slot) inputs[slot].current?.click()
  }

  const onFile = (slot: Slot) => async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) return toast('請選擇圖片檔')
    if (slot === 'logo') {
      try {
        set('logo', await readLogo(file))
      } catch {
        toast('無法讀取這張圖片')
      }
    } else setCropping({ slot, file })
  }

  const reset = async () => {
    if (!(await confirm({ title: '重設為範例卡？', message: '你的照片、文字與數據都會從這台裝置刪除。', confirmText: '重設', danger: true }))) return
    await clearCard().catch(() => undefined)
    setCard(() => SAMPLE)
    toast('已重設為範例卡')
  }

  const bioLen = [...card.bio].length

  return (
    <div className={inline ? 'hc-side' : 'sheet-backdrop'} onClick={inline ? undefined : onClose}>
      <div
        className={'hc-editor' + (inline ? ' hc-editor-inline' : ' sheet')}
        role={inline ? 'region' : 'dialog'}
        aria-modal={inline ? undefined : true}
        aria-labelledby="hc-edit-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="hc-editor-head">
          <h2 id="hc-edit-title">編輯卡片</h2>
        </div>

        {/* both sides, live, while editing (beside the card there's no need) */}
        {!inline && (
          <div className="hc-mini">
            <CardCanvas side="front" card={card} assets={assets} scale={0.6} />
            <CardCanvas side="back" card={card} assets={assets} scale={0.6} />
          </div>
        )}

        <div className="hc-toggle hc-tabs" role="tablist" aria-label="編輯項目" style={{ '--n': TABS.length, '--i': TABS.findIndex((t) => t.id === tab) } as CSSProperties}>
          <span className="hc-toggle-knob" aria-hidden />
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" id={`hc-tab-${t.id}`} aria-controls={`hc-pane-${t.id}`} aria-selected={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>

        <div className="hc-scroll">
          {tab === 'look' && (
            <div className="hc-pane" role="tabpanel" id="hc-pane-look" aria-labelledby="hc-tab-look">
            <section className="hc-sec">
              <h3>照片</h3>
              <div className="hc-photos">
                <PhotoTile label="正面球員照" hint="建議上傳去背 PNG" value={card.photo} sample={SAMPLE_PICS.photo} onPick={() => upload('photo')} onRemove={() => set('photo', '')} />
                <PhotoTile label="背面大頭照" hint="上半身正面照" value={card.portrait} sample={SAMPLE_PICS.portrait} onPick={() => upload('portrait')} onRemove={() => set('portrait', '')} />
                <PhotoTile label="球隊 Logo" hint="建議上傳去背 PNG" value={card.logo} sample={SAMPLE_PICS.logo} onPick={() => upload('logo')} onRemove={() => set('logo', '')} contain />
              </div>
              {(['photo', 'portrait', 'logo'] as const).map((s) => (
                <input key={s} ref={inputs[s]} type="file" accept="image/*" hidden onChange={onFile(s)} />
              ))}
              <p className="hc-hint">你所提供的照片不會上傳到 HOOPERALLY.。請只上傳你本人或已取得當事人同意的照片。</p>
            </section>
            <section className="hc-sec">
              <h3>球隊主色</h3>
              <div className="hc-presets">
                {COLOR_PRESETS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    className={'hc-preset' + (p.colors.join() === card.colors.join() ? ' on' : '')}
                    onClick={() => set('colors', p.colors)}
                    aria-label={`配色：${p.name}`}
                  >
                    <span className="hc-swatches" aria-hidden>{p.colors.map((c, i) => <i key={i} style={{ background: c }} />)}</span>
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="hc-colors">
                {(['主色', '副色', '第三色'] as const).map((label, i) => (
                  <label key={label} className="hc-color">
                    <span className="hc-color-chip" style={{ '--c': card.colors[i] } as CSSProperties}>
                      <input type="color" value={card.colors[i]} onChange={(e) => setColor(i, e.target.value)} />
                    </span>
                    <b>{label}</b>
                    <small>{['名牌・背面標頭', '卡片外框', '名字・背號・隊名'][i]}</small>
                  </label>
                ))}
              </div>
            </section>
            </div>
          )}

          {tab === 'info' && (
            <div className="hc-pane" role="tabpanel" id="hc-pane-info" aria-labelledby="hc-tab-info">
            <section className="hc-sec">
              <h3>基本資料</h3>
              <label className="set-field">
                <span>卡片名字（英文名以空格分兩行）</span>
                <input className="set-big" value={card.name} maxLength={24} onChange={(e) => set('name', e.target.value)} placeholder="Hooper George" />
              </label>
              <div className="hc-two">
                <label className="set-field">
                  <span>背號</span>
                  <input className="set-big set-handle" value={card.number} maxLength={3} inputMode="numeric" onChange={(e) => set('number', e.target.value.replace(/[^0-9]/g, ''))} placeholder="23" />
                </label>
                <label className="set-field">
                  <span>球隊名稱</span>
                  <input className="set-big set-handle" value={card.team} maxLength={30} onChange={(e) => set('team', e.target.value)} placeholder="HOOPERALLY. HOOPERS" />
                </label>
              </div>
            </section>
            <section className="hc-sec">
              <h3>
                個人簡介 <small className={bioLen > 300 ? 'over' : ''}>{bioLen} / 320</small>
              </h3>
              <label className="set-field">
                <textarea className="set-area" value={card.bio} rows={7} maxLength={320} onChange={(e) => set('bio', e.target.value)} placeholder="你的球風、位置、招牌動作…" aria-label="個人簡介" />
              </label>
              <p className="hc-hint">空一行可以分段；文字太長時卡片上的字會自動縮小。</p>
            </section>
            </div>
          )}

          {tab === 'stats' && (
            <div className="hc-pane" role="tabpanel" id="hc-pane-stats" aria-labelledby="hc-tab-stats">
            <section className="hc-sec">
              <h3>數據</h3>
              <div className="hc-stats">
                {STAT_COLUMNS.map((c) => (
                  <label key={c.key} className={'set-field' + (c.key === 'season' || c.key === 'team' ? ' wide' : '')}>
                    <span>{c.label} <small>{c.hint}</small></span>
                    <input
                      className="set-big set-handle"
                      value={card.stats[c.key]}
                      maxLength={c.key === 'team' ? 12 : c.key === 'season' ? 9 : 6}
                      inputMode={c.key === 'team' ? 'text' : c.key === 'season' ? 'numeric' : 'decimal'}
                      onChange={(e) => setStat(c.key, e.target.value)}
                    />
                  </label>
                ))}
              </div>
            </section>
            </div>
          )}
        </div>

        <div className="hc-editor-foot">
          <button type="button" className="btn btn-ghost" onClick={reset}>重設為範例卡</button>
          {!inline && <button type="button" className="btn btn-primary" onClick={onClose}>完成</button>}
        </div>
      </div>

      {asking && (
        <div className="sheet-backdrop hc-consent" onClick={(e) => { e.stopPropagation(); setAsking(null) }}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="hc-consent-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="hc-consent-title">上傳照片前</h2>
            <p>
              請只上傳你本人，或已取得照片中人物同意的照片，並確認你有權使用照片與球隊 Logo。{'\n\n'}
              照片與卡片資料只存在這台裝置的瀏覽器中，不會上傳到 HOOPERALLY. 的伺服器；我們不會蒐集、使用或公開你的肖像與個人資料。
            </p>
            <div className="btn-pair">
              <button type="button" className="btn btn-ghost" onClick={() => setAsking(null)}>取消</button>
              <button type="button" className="btn btn-primary" onClick={agree}>我確認，選照片</button>
            </div>
          </div>
        </div>
      )}

      {cropping && (
        <div onClick={(e) => e.stopPropagation()}>
          <AvatarCropper
            file={cropping.file}
            aspect={cropping.slot === 'photo' ? PHOTO_ASPECT : PORTRAIT_ASPECT}
            size={cropping.slot === 'photo' ? 1100 : 360}
            round={false}
            fit={cropping.slot === 'photo'}
            keepAlpha={cropping.slot === 'photo'}
            title={cropping.slot === 'photo' ? '調整正面球員照' : '調整背面大頭照'}
            onDone={(url) => { set(cropping.slot, url); setCropping(null) }}
            onCancel={() => setCropping(null)}
          />
        </div>
      )}
    </div>
  )
}

function PhotoTile({ label, hint, value, sample, onPick, onRemove, contain }: {
  label: string
  hint: string
  /** null: still the sample's picture; '': none */
  value: string | null
  sample: string
  onPick: () => void
  onRemove: () => void
  contain?: boolean
}) {
  return (
    <div className="hc-tile">
      <button type="button" className={'hc-tile-pic' + (contain ? ' contain' : '')} onClick={onPick} aria-label={`上傳${label}`}>
        {value !== '' ? <img src={value ?? sample} alt="" /> : <span aria-hidden>＋</span>}
        {value === null && <em className="hc-tile-tag">範例</em>}
      </button>
      <b>{label}</b>
      <small>{hint}</small>
      <span className="hc-tile-acts">
        <button type="button" onClick={onPick}>{value !== '' ? '更換' : '上傳'}</button>
        {value !== '' && <button type="button" onClick={onRemove}>移除</button>}
      </span>
    </div>
  )
}
