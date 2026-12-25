import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import type { Ok } from '../lib/store'
import { useLightChrome, useUI } from '../components/ui'
import { AvatarCropper } from '../components/AvatarCropper'
import type { CropView } from '../components/AvatarCropper'
import { IconBack, IconPlayerCard, IconSend } from '../components/Icons'
import { ShareOutMenu, ShareSheet } from '../components/ShareGame'
import {
  CARD_H, CARD_W, COLOR_PRESETS, PATCH_ASPECT, PHOTO_ASPECT, PORTRAIT_ASPECT, SAMPLE, SAMPLE_PICS, MAX_CARDS, SAMPLE_SIGNATURE_URL, STAT_COLUMNS, TEMPLATES,
  cardFile, cardFiles, cardPictures, clearCard, fabricPreview, renderCardStory, loadAssets, loadCard, loadCardFonts, readLogo, readPicture, renderSide, saveCard,
} from '../lib/playerCard'
import type { CardAssets, CardData, CardStats } from '../lib/playerCard'
import { Bounce, WordmarkLoader } from '../components/Loader'

/**
 * 球員卡生成器 (HOOPER CARD): a trading card of yourself, front (action photo, logo, name) and back
 * (portrait, team, number, 個人簡介, a season's stats), in up to three team colours.
 * 正 / 反 flips the card; 編輯卡片 opens the editor; 儲存卡片 saves both sides as images;
 * 存到球員卡收藏 uploads the finished card (its two pictures only) to the account's 休息室 (/me/cards).
 * The card and its photos stay on this device (IndexedDB), never uploaded.
 */

type Side = 'front' | 'back'
type Slot = 'photo' | 'portrait' | 'logo' | 'patch'
type Tab = 'template' | 'look' | 'info' | 'stats'

/**
 * 編輯卡片 in the order a card is made: pick a 模板, then 設計 it (photos, colours), then 球員資料,
 * last 球員數據; split up so none of it is a long scroll away from the preview
 */
const TABS: { id: Tab; label: string }[] = [
  { id: 'template', label: '模板' },
  { id: 'look', label: '設計' },
  { id: 'info', label: '球員資料' },
  { id: 'stats', label: '球員數據' },
]

export function PlayerCard() {
  useLightChrome()
  const nav = useNavigate()
  const { toast } = useUI()
  const [card, setCard] = useState<CardData>(SAMPLE)
  // 存到球員卡收藏: the sheet asking 公開 or not; then the card as it was kept, so it isn't kept twice unchanged
  const [keeping, setKeeping] = useState(false)
  const [keptCard, setKeptCard] = useState<{ card: CardData; id: string } | null>(null)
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
    // one after the other: two downloads started together, Safari keeps only the last (the back)
    for (const [i, f] of files.entries()) {
      if (i) await new Promise((r) => setTimeout(r, 700))
      const url = URL.createObjectURL(f)
      const a = document.createElement('a')
      a.href = url
      a.download = f.name
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    }
    toast('已儲存卡片正反兩面')
  }

  const { db } = useStore()
  // the card as it was kept, while it's still in 球員卡收藏 (it may have been deleted there since)
  const keptId = keptCard?.card === card && (db.cards ?? []).some((c) => c.id === keptCard.id) ? keptCard.id : null
  const kept = keptId !== null
  const full = (db.cards?.length ?? 0) >= MAX_CARDS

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

        <div className="hc-keep-row">
          <button
            type="button"
            className="hc-keep"
            onClick={() => (full ? toast(`球員卡收藏最多 ${MAX_CARDS} 張，先到收藏刪掉幾張再存`) : setKeeping(true))}
            disabled={!assets || kept}
          >
            <IconPlayerCard width={15} height={20} />
            {kept ? '已存到球員卡收藏' : full ? '球員卡收藏已滿' : '存到球員卡收藏'}
          </button>
          <Link to="/me/cards" className="hc-keep-link">查看收藏</Link>
        </div>

        {sample && <p className="hc-note">這是範例卡：{wide ? '在右邊' : '按「編輯卡片」'}換上你的照片、球隊與數據。</p>}
        <p className="hc-note hc-privacy">
          照片與資料只存在這台裝置；只有你按「存到球員卡收藏」或把卡片傳給球友時，才會把完成的卡片圖片存到你的帳號。我們不會把你的肖像或個人資料用在其他地方。
          <a href="/privacy.html" target="_blank" rel="noreferrer">隱私權政策</a>
        </p>
        </div>

        {wide && <Editor inline card={card} setCard={setCard} assets={assets} onClose={() => undefined} />}
      </div>

      {keeping && assets && <KeepSheet card={card} assets={assets} onDone={(id) => { if (id) setKeptCard({ card, id }); setKeeping(false) }} />}

      {sharing && assets && (
        <CardShareSheet card={card} assets={assets} side={sharing} keptId={keptId} full={full} onKept={(id) => setKeptCard({ card, id })} onClose={() => setSharing(null)} />
      )}

      {editing && !wide && <Editor card={card} setCard={setCard} assets={assets} onClose={() => setEditing(false)} />}
    </div>
  )
}

/**
 * 存到球員卡收藏: says what is uploaded (the two finished pictures, not the photos) and asks whether to
 * show the card on the HOOPER 檔案. onDone(the card's id) once it is kept, onDone(null) if not.
 */
function KeepSheet({ card, assets, onDone }: { card: CardData; assets: CardAssets; onDone: (keptId: string | null) => void }) {
  const { addCard } = useStore()
  const { toast } = useUI()
  const [pics, setPics] = useState<{ front: string; back: string } | null>(null)
  const [isPublic, setPublic] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    cardPictures(card, assets).then((p) => live && setPics(p), () => live && setPics(null))
    return () => { live = false }
  }, [card, assets])

  const submit = async () => {
    if (!pics) return
    setBusy(true)
    const r = await addCard({ name: card.name.trim().slice(0, 40), team: card.team.trim().slice(0, 40), number: card.number.trim().slice(0, 6), ...pics, isPublic })
    setBusy(false)
    if (!r.ok) return toast(r.error)
    toast(isPublic ? '已存到球員卡收藏，並公開在你的 HOOPER 檔案' : '已存到球員卡收藏')
    onDone(r.value)
  }

  return (
    <div className="sheet-backdrop" onClick={() => !busy && onDone(null)}>
      <div className="sheet hc-keep-sheet" role="dialog" aria-modal="true" aria-labelledby="hc-keep-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="hc-keep-title">存到球員卡收藏</h2>
        <div className="hc-keep-pics" aria-hidden>
          {pics ? <><img src={pics.front} alt="" /><img src={pics.back} alt="" /></> : <WordmarkLoader className="hc-keep-wait" label="產生卡片中" />}
        </div>
        <p className="hc-keep-text">
          我們會把這張卡的<b>正反兩面圖片</b>存到你的球員檔案；你上傳的原始照片和簽名不會上傳。
        </p>
        <label className="hc-keep-public">
          <span>
            <b>公開在我的 HOOPER 檔案</b>
            <small>球友可以在你的檔案看到</small>
          </span>
          <button type="button" role="switch" aria-checked={isPublic} className={'toggle' + (isPublic ? ' on' : '')} onClick={() => setPublic((v) => !v)}>
            <i />
          </button>
        </label>
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={() => onDone(null)} disabled={busy}>取消</button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={!pics || busy}>{busy ? <><Bounce />上傳中</> : '存到收藏'}</button>
        </div>
      </div>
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
  }, [card.photo, card.portrait, card.logo, card.signature, card.patch])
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
 * 分享球員卡 (the same sheet as a 球員卡收藏 card's, ShareCard.tsx): send it to friends in chat, or the side
 * that was showing as a picture (LINE, Instagram 訊息, 分享到…) or a 限時動態.
 * Chat needs the card's pictures on the server: a card not kept yet is kept first (not public), once.
 */
function CardShareSheet({ card, assets, side, keptId, full, onKept, onClose }: {
  card: CardData
  assets: CardAssets
  side: Side
  /** the card's id in 球員卡收藏, if it's kept as it is now */
  keptId: string | null
  full: boolean
  onKept: (id: string) => void
  onClose: () => void
}) {
  const { addCard, shareCard } = useStore()
  const send = async (toIds: string[]): Promise<Ok> => {
    let id = keptId
    if (!id) {
      if (full) return { ok: false, error: `球員卡收藏最多 ${MAX_CARDS} 張，先到收藏刪掉幾張再傳` }
      const pics = await cardPictures(card, assets).catch(() => null)
      if (!pics) return { ok: false, error: '無法產生卡片圖片' }
      const r = await addCard({ name: card.name.trim().slice(0, 40), team: card.team.trim().slice(0, 40), number: card.number.trim().slice(0, 6), ...pics, isPublic: false })
      if (!r.ok) return r
      id = r.value
      onKept(id)
    }
    return shareCard(id, toIds)
  }
  return (
    <ShareSheet
      onSend={send}
      sentText={(n) => (keptId ? `已分享給 ${n} 位球友` : `已分享給 ${n} 位球友，卡片也存到球員卡收藏（未公開）`)}
      emptyHint={keptId ? '搜尋球友的名字，或用「分享到…」傳出去' : '搜尋球友的名字傳到聊天室（卡片會存到球員卡收藏，不公開），或用「分享到…」傳出去'}
      onClose={onClose}
      out={(close) => <CardShareMenu card={card} assets={assets} side={side} onClose={close} />}
    />
  )
}

/**
 * 分享到…: the side that was showing, as a picture (LINE, Instagram 訊息, 分享到…) or as a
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
  // the crop window: a fresh upload, or 調整 of one already on the card (its original, where it was left)
  const [cropping, setCropping] = useState<{ slot: Slot; src: string; view?: CropView } | null>(null)
  const [asking, setAsking] = useState<Slot | null>(null)
  const [tab, setTab] = useState<Tab>('template')
  const [signing, setSigning] = useState(false)
  const inputs = { photo: useRef<HTMLInputElement>(null), portrait: useRef<HTMLInputElement>(null), logo: useRef<HTMLInputElement>(null), patch: useRef<HTMLInputElement>(null) }

  const set = <K extends keyof CardData>(k: K, v: CardData[K]) => setCard((c) => ({ ...c, [k]: v }))
  const setStat = (k: keyof CardStats, v: string) => setCard((c) => ({ ...c, stats: { ...c.stats, [k]: v } }))
  // the woven swatch in the card's colours, for the tile while no fabric photo is picked
  const fabric = useMemo(() => (card.template === 'patch' ? fabricPreview(card.colors) : ''), [card.template, card.colors])
  const setColor = (i: number, v: string) => setCard((c) => ({ ...c, colors: c.colors.map((x, j) => (j === i ? v : x)) as CardData['colors'] }))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !inline && !cropping && !asking && !signing && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, cropping, asking, inline, signing])

  /** The first photo asks for consent; the file picker opens from that same tap. */
  const upload = (slot: Slot) => {
    if (!card.consent && slot !== 'logo' && slot !== 'patch') return setAsking(slot)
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
    try {
      if (slot === 'logo') {
        // a logo goes on as it is (whole); 調整 can crop it afterwards
        const src = await readLogo(file)
        setCard((c) => ({ ...c, logo: src, crops: { ...c.crops, logo: { src } } }))
      } else setCropping({ slot, src: await readPicture(file) })
    } catch {
      toast('無法讀取這張圖片')
    }
  }

  /** 調整: back into the crop window with the original photo, where it was left */
  const adjust = (slot: Slot) => {
    const kept = card.crops?.[slot]
    // cards made before originals were kept: start from the cropped picture itself
    const src = kept?.src ?? card[slot]
    if (src) setCropping({ slot, src, view: kept?.view })
  }

  const remove = (slot: Slot) =>
    setCard((c) => {
      const crops = { ...c.crops }
      delete crops[slot]
      // no fabric photo: back to the swatch woven in the team colours
      return { ...c, [slot]: slot === 'patch' ? null : '', crops }
    })

  const reset = async () => {
    if (!(await confirm({ title: '重設為範例卡？', message: '你的照片、文字與數據都會從這台裝置刪除；已存到球員卡收藏的卡片不受影響。', confirmText: '重設', danger: true }))) return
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
          {tab === 'template' && (
            <div className="hc-pane" role="tabpanel" id="hc-pane-template" aria-labelledby="hc-tab-template">
            <section className="hc-sec">
              <h3>模板</h3>
              <div className="hc-templates" role="radiogroup" aria-label="卡片模板">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={card.template === t.id}
                    className={'hc-template' + (card.template === t.id ? ' on' : '')}
                    onClick={() => set('template', t.id)}
                  >
                    <CardCanvas side="front" card={{ ...card, template: t.id }} assets={assets} scale={0.3} />
                    <b>{t.name}</b>
                  </button>
                ))}
              </div>
              <p className="hc-hint">模板只換正面的設計，背面、照片和資料都會沿用。</p>
            </section>
            </div>
          )}

          {tab === 'look' && (
            <div className="hc-pane" role="tabpanel" id="hc-pane-look" aria-labelledby="hc-tab-look">
            {card.template === 'auto' && (
              <section className="hc-sec">
                <h3>簽名</h3>
                <div className="hc-sign">
                  <button type="button" className="hc-sign-pic" onClick={() => setSigning(true)} aria-label={card.signature === '' ? '簽名' : '重新簽名'}>
                    {card.signature === '' ? <span>點這裡簽名</span> : <img src={card.signature ?? SAMPLE_SIGNATURE_PREVIEW} alt="" />}
                    {card.signature === null && <em className="hc-tile-tag">範例</em>}
                  </button>
                  <span className="hc-tile-acts">
                    <button type="button" onClick={() => setSigning(true)}>{card.signature === '' ? '簽名' : '重簽'}</button>
                    {card.signature !== '' && <button type="button" onClick={() => set('signature', '')}>移除</button>}
                  </span>
                </div>
                <p className="hc-hint">用手指或滑鼠簽名，也可以上傳簽名照片；簽名會用主色印在卡片上。</p>
              </section>
            )}
            {card.template === 'patch' && (
              <section className="hc-sec">
                <h3>球衣碎片</h3>
                <div className="hc-patch">
                  <PhotoTile label="球衣碎片" hint="球衣布料特寫照" value={card.patch} sample={fabric} sampleTag="隊色" onPick={() => upload('patch')} onAdjust={() => adjust('patch')} onRemove={() => remove('patch')} />
                </div>
                <p className="hc-hint">拍一張你球衣布料的特寫放進卡片的碎片窗；沒有放照片時，會用你的隊色織出一塊球衣布。</p>
              </section>
            )}
            <section className="hc-sec">
              <h3>照片</h3>
              <div className="hc-photos">
                <PhotoTile label="正面球員照" hint="建議上傳去背 PNG" value={card.photo} sample={SAMPLE_PICS.photo} onPick={() => upload('photo')} onAdjust={() => adjust('photo')} onRemove={() => remove('photo')} />
                <PhotoTile label="背面大頭照" hint="上半身正面照" value={card.portrait} sample={SAMPLE_PICS.portrait} onPick={() => upload('portrait')} onAdjust={() => adjust('portrait')} onRemove={() => remove('portrait')} />
                <PhotoTile label="球隊 Logo" hint="建議上傳去背 PNG" value={card.logo} sample={SAMPLE_PICS.logo} onPick={() => upload('logo')} onAdjust={() => adjust('logo')} onRemove={() => remove('logo')} contain />
              </div>
              {(['photo', 'portrait', 'logo', 'patch'] as const).map((s) => (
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

      {signing && (
        <div onClick={(e) => e.stopPropagation()}>
          <SignaturePad onDone={(url) => { set('signature', url); setSigning(false) }} onCancel={() => setSigning(false)} />
        </div>
      )}

      {cropping && (
        <div onClick={(e) => e.stopPropagation()}>
          <AvatarCropper
            file={cropping.src}
            initial={cropping.view}
            {...CROP[cropping.slot]}
            round={false}
            onDone={(url, view) => {
              const { slot, src } = cropping
              setCard((c) => ({ ...c, [slot]: url, crops: { ...c.crops, [slot]: { src, view } } }))
              setCropping(null)
            }}
            onCancel={() => setCropping(null)}
          />
        </div>
      )}
    </div>
  )
}

/** the crop window for each picture: its shape, output width, and whether it may show the whole (cut-out) photo */
const CROP: Record<Slot, { aspect: number; size: number; fit: boolean; keepAlpha: boolean; startFit: boolean; title: string }> = {
  photo: { aspect: PHOTO_ASPECT, size: 1100, fit: true, keepAlpha: true, startFit: false, title: '調整正面球員照' },
  portrait: { aspect: PORTRAIT_ASPECT, size: 360, fit: false, keepAlpha: false, startFit: false, title: '調整背面大頭照' },
  logo: { aspect: 1, size: 600, fit: true, keepAlpha: true, startFit: true, title: '調整球隊 Logo' },
  patch: { aspect: PATCH_ASPECT, size: 480, fit: false, keepAlpha: false, startFit: false, title: '調整球衣碎片' },
}

function PhotoTile({ label, hint, value, sample, sampleTag = '範例', onPick, onAdjust, onRemove, contain }: {
  label: string
  hint: string
  /** null: still the sample's picture; '': none */
  value: string | null
  sample: string
  /** the tag on the tile while it shows `sample` */
  sampleTag?: string
  onPick: () => void
  onAdjust: () => void
  onRemove: () => void
  contain?: boolean
}) {
  return (
    <div className="hc-tile">
      <button type="button" className={'hc-tile-pic' + (contain ? ' contain' : '')} onClick={onPick} aria-label={`上傳${label}`}>
        {value !== '' ? <img src={value ?? sample} alt="" /> : <span aria-hidden>＋</span>}
        {value === null && <em className="hc-tile-tag">{sampleTag}</em>}
      </button>
      <b>{label}</b>
      <small>{hint}</small>
      <span className="hc-tile-acts">
        <button type="button" onClick={onPick}>{value !== '' ? '更換' : '上傳'}</button>
        {value && <button type="button" onClick={onAdjust}>調整</button>}
        {value !== '' && !(value === null && sampleTag !== '範例') && <button type="button" onClick={onRemove}>移除</button>}
      </span>
    </div>
  )
}

/** the sample autograph as shown in the editor (drawn the same way as on the card) */
const SAMPLE_SIGNATURE_PREVIEW = SAMPLE_SIGNATURE_URL

type Point = { x: number; y: number; t: number }

/**
 * 簽名: sign with a finger or the mouse on a white pad shaped like the card's signature board,
 * or pick a photo of a signature (its dark ink is kept, the paper dropped).
 * Resolves to a PNG of black strokes on transparent; the card tints it 主色.
 */
function SignaturePad({ onDone, onCancel }: { onDone: (dataUrl: string) => void; onCancel: () => void }) {
  const { toast } = useUI()
  const ref = useRef<HTMLCanvasElement>(null)
  const strokes = useRef<Point[][]>([])
  const drawing = useRef<Point[] | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [count, setCount] = useState(0)
  // the board's proportions (352 × 122 on the card)
  const W = 330
  const H = Math.round((W * 122) / 352)
  const S = 3 // stored at 3× for a crisp print

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const paint = () => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.setTransform(S, 0, 0, S, 0, 0)
    ctx.strokeStyle = '#000'
    ctx.fillStyle = '#000'
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const st of [...strokes.current, ...(drawing.current ? [drawing.current] : [])]) {
      if (st.length === 1) {
        ctx.beginPath()
        ctx.arc(st[0].x, st[0].y, 2.3, 0, Math.PI * 2)
        ctx.fill()
        continue
      }
      // a pen: thinner where it moves fast, smoothed through the midpoints
      for (let i = 1; i < st.length; i++) {
        const a = st[i - 1]
        const b = st[i]
        const v = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, b.t - a.t)
        ctx.lineWidth = Math.max(2.2, 4.6 - v * 1.4)
        ctx.beginPath()
        const m0 = i > 1 ? { x: (st[i - 2].x + a.x) / 2, y: (st[i - 2].y + a.y) / 2 } : a
        const m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        ctx.moveTo(m0.x, m0.y)
        ctx.quadraticCurveTo(a.x, a.y, m1.x, m1.y)
        ctx.stroke()
      }
    }
  }

  const at = (e: ReactPointerEvent<HTMLCanvasElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H, t: e.timeStamp }
  }
  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = [at(e)]
    paint()
  }
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    drawing.current.push(at(e))
    paint()
  }
  const up = () => {
    if (!drawing.current) return
    strokes.current.push(drawing.current)
    drawing.current = null
    setCount(strokes.current.length)
    paint()
  }
  const undo = () => {
    strokes.current.pop()
    setCount(strokes.current.length)
    paint()
  }
  const clear = () => {
    strokes.current = []
    setCount(0)
    paint()
  }

  /** a photo of a signature: dark ink becomes black, the paper see-through */
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const url = URL.createObjectURL(file)
    try {
      const img = await new Promise<HTMLImageElement>((res, rej) => {
        const i = new Image()
        i.onload = () => res(i)
        i.onerror = rej
        i.src = url
      })
      const k = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight))
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(img.naturalWidth * k))
      c.height = Math.max(1, Math.round(img.naturalHeight * k))
      const x = c.getContext('2d')!
      x.drawImage(img, 0, 0, c.width, c.height)
      const d = x.getImageData(0, 0, c.width, c.height)
      const p = d.data
      for (let i = 0; i < p.length; i += 4) {
        const lum = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]
        // paper (light) → clear, ink (dark) → solid, a soft edge between
        const ink = Math.max(0, Math.min(1, (190 - lum) / 90))
        p[i + 3] = Math.round(p[i + 3] * ink)
        p[i] = p[i + 1] = p[i + 2] = 0
      }
      x.putImageData(d, 0, 0)
      onDone(c.toDataURL('image/png'))
    } catch {
      toast('無法讀取這張圖片')
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  return (
    <div className="sheet-backdrop hc-consent" onClick={onCancel}>
      <div className="dialog hc-sign-dialog" role="dialog" aria-modal="true" aria-labelledby="hc-sign-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="hc-sign-title">簽名</h2>
        <canvas
          ref={ref}
          className="hc-sign-pad"
          width={W * S}
          height={H * S}
          style={{ aspectRatio: `${W} / ${H}` }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          aria-label="簽名板：用手指或滑鼠在這裡簽名"
        />
        <div className="hc-sign-tools">
          <button type="button" onClick={undo} disabled={!count}>復原</button>
          <button type="button" onClick={clear} disabled={!count}>清除</button>
          <button type="button" onClick={() => fileRef.current?.click()}>上傳簽名照片</button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
        </div>
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>取消</button>
          <button type="button" className="btn btn-primary" disabled={!count} onClick={() => ref.current && onDone(ref.current.toDataURL('image/png'))}>確定</button>
        </div>
      </div>
    </div>
  )
}
