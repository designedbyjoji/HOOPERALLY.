import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, CSSProperties, FormEvent } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../lib/store'
import type { EventSubmission } from '../lib/store'
import { useUI } from '../components/ui'
import { IconBack, IconCheck, IconPlus } from '../components/Icons'
import { EventCard } from '../components/EventCard'
import { Card, Editable, Stepper } from './GameForm'
import { lessMotion, RALLY_MS, RallyOverlay, wait } from '../components/Loader'
import type { RallyPhase } from '../components/Loader'
import { EVENT_LIMITS, prepareEventImage, shortDate } from '../lib/events'
import type { MyEventListing } from '../types'

type Form = Omit<EventSubmission, 'consent'>

const EMPTY: Form = {
  title: '', subtitle: '', tagline1: '', tagline2: '', image: '', url: '',
  organizer: '', contact: '', startsOn: '', endsOn: '', note: '',
}

/** Like 建立球局: one kind of information a step, then 確認資料. */
const STEPS = ['卡片內容', '賽事資訊', '確認資料'] as const
const LAST = STEPS.length - 1

/** What the organizer agrees to before sending (see public/privacy.html 第五條, terms.html 第九條). */
const CONSENTS = [
  '我是這場比賽的主辦單位，或已取得主辦單位同意代為刊登。',
  '同意 HOOPERALLY. 在首頁「打個比賽？」展示這場比賽的標題（主標題＋附標題）、Slogan、主視覺與賽事連結，並為顯示需要縮放、裁切主視覺。',
  '主視覺與文字是主辦單位有權使用的內容；圖中可辨識的人物已同意入鏡並公開展示。',
  '了解送出後需經審核，HOOPERALLY. 可決定是否刊登，並在比賽結束或內容不適當時下架。',
]

/** A listing as the form's fields: its 主視覺 stays its URL until a new one is picked. */
const formOf = (ev: MyEventListing): Form => ({
  title: ev.title, subtitle: ev.subtitle, tagline1: ev.tagline1, tagline2: ev.tagline2, image: ev.image, url: ev.url,
  organizer: ev.organizer, contact: ev.contact, startsOn: ev.startsOn ?? '', endsOn: ev.endsOn ?? '', note: ev.note,
})

/**
 * 刊登賽事 (/events/new): an organizer asks for a card on Home's「打個比賽？」, in steps like 建立球局:
 * 卡片內容 (with the card previewed live), 賽事資訊 (for the admin only), 確認資料. 送出審核 then asks
 * them to agree to the 刊登授權, and the court draws itself while it is sent. An admin approves it in 管理後台.
 *
 * /me/events/:id/edit: the same form for one of their own waiting for review or 退回修改, filled in with
 * what they sent and opening on 確認資料 (tap what to change), with the admin's 修改建議 on top.
 * Sending it puts it back in review. Their listings are at /me/events (Profile → 刊登賽事).
 */
export function EventSubmit() {
  const { id } = useParams()
  const { db, submitEvent, updateEvent } = useStore()
  const nav = useNavigate()
  const { toast, confirm } = useUI()
  const editing = id ? (db.myEvents ?? []).find((e) => e.id === id) : undefined
  const [initial] = useState<Form>(() => (editing ? formOf(editing) : EMPTY))
  const [f, setF] = useState<Form>(initial)
  const [step, setStep] = useState(editing ? STEPS.length - 1 : 0)
  const [print, setPrint] = useState<RallyPhase | null>(null)
  const [fromSummary, setFromSummary] = useState(false)
  const [consenting, setConsenting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  // the header's height, so the steps and the preview stick just under it (phone)
  const head = useRef<HTMLElement>(null)
  const [headH, setHeadH] = useState(0)
  useEffect(() => {
    const el = head.current
    if (!el) return
    const ro = new ResizeObserver(() => setHeadH(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const touched = JSON.stringify(f) !== JSON.stringify(initial)

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [step])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((prev) => ({ ...prev, [k]: v }))
    setError('')
  }

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0]
    e.target.value = ''
    if (!picked) return
    setReading(true)
    try {
      set('image', await prepareEventImage(picked))
    } catch {
      toast('這張圖片讀不出來，換一張試試')
    } finally {
      setReading(false)
    }
  }

  /** Checks one step; returns the problem to show, if any. */
  const check = (s: number): string => {
    if (s === 0) {
      if (!f.image) return '請上傳比賽主視覺'
      if (!f.title.trim()) return '請填寫主標題'
    }
    if (s === 1) {
      if (!/^https:\/\/\S+\.\S+/.test(f.url.trim())) return '賽事連結需為 https:// 開頭的網址'
      if (!f.organizer.trim()) return '請填寫主辦單位'
      if (!f.contact.trim()) return '請留下聯絡方式，審核時才找得到你'
      if (f.startsOn && f.endsOn && f.endsOn < f.startsOn) return '結束日期不能早於開始日期'
    }
    return ''
  }

  const go = (s: number) => {
    setError('')
    setStep(s)
    if (s === LAST) setFromSummary(false)
  }
  /** From 確認資料: open the step that holds this item; 完成 brings you back. */
  const editStep = (s: number) => {
    setFromSummary(true)
    go(s)
  }

  const next = (e: FormEvent) => {
    e.preventDefault()
    if (step < LAST) {
      const why = check(step)
      return why ? setError(why) : go(fromSummary ? LAST : step + 1)
    }
    for (const s of [0, 1]) {
      const why = check(s)
      if (why) {
        go(s)
        return setError(why)
      }
    }
    setConsenting(true)
  }

  /**
   * After 同意並送出: the court draws itself (RallyOverlay, as when creating a game) for at least
   * RALLY_MS.min, then 我的刊登. A failure says so and returns to 確認資料 with the reason.
   */
  const send = async () => {
    setBusy(true)
    setConsenting(false)
    setError('')
    const still = lessMotion()
    const ms = (n: number) => (still ? Math.min(n, 150) : n)
    setPrint('working')
    const input = { ...f, url: f.url.trim(), consent: true }
    const [r] = await Promise.all([
      // an unchanged 主視覺 is still its URL: send only a new one
      editing ? updateEvent(editing.id, { ...input, image: f.image.startsWith('data:') ? f.image : '' }) : submitEvent(input),
      wait(ms(RALLY_MS.min)),
    ])
    if (!r.ok) {
      setPrint('failed')
      await wait(ms(RALLY_MS.fail))
      setPrint(null)
      setBusy(false)
      return setError(r.error)
    }
    setPrint('done')
    await wait(ms(RALLY_MS.done))
    setPrint('leaving')
    await wait(ms(RALLY_MS.leave))
    toast('審核結果會出現在通知')
    nav('/me/events', { replace: true })
  }

  const back = async () => {
    if (step > 0 && !fromSummary) return go(step - 1)
    if (fromSummary) return go(LAST)
    if (!touched || (await confirm({ title: editing ? '放棄這次的修改？' : '放棄還沒送出的刊登？', confirmText: '放棄', cancelText: editing ? '繼續修改' : '繼續填', danger: true }))) {
      if (history.length > 1) nav(-1)
      else nav(editing ? '/me/events' : '/')
    }
  }

  // a listing that is gone, or already reviewed (only those waiting or 退回修改 can change); not while it is being sent
  if (id && !print && (!editing || (editing.status !== 'pending' && editing.status !== 'rejected'))) return <Navigate to="/me/events" replace />

  const preview = {
    title: f.title.trim() || '你的比賽主標題',
    subtitle: f.subtitle.trim() || (f.title ? '' : '附標題'),
    tagline1: f.tagline1.trim() || (f.title ? '' : 'YOUR SLOGAN,'),
    tagline2: f.tagline2.trim() || (f.title ? '' : 'SECOND LINE.'),
    image: f.image,
    url: '',
  }

  const action = (
    <button type="submit" className="pill-btn" disabled={busy || reading}>
      {step < LAST ? (fromSummary ? '完成' : '下一步') : editing ? '重新送出審核' : '送出審核'}
    </button>
  )

  return (
    <div className="set-page">
      <header ref={head} className="gmap-head set-head">
        <button type="button" className="gmap-back" onClick={back} aria-label="返回"><IconBack width={26} height={26} /></button>
        <h1 className="gmap-title">
          <span className="wordmark">LIST YOUR GAME</span>
          <span className="gmap-sub">{editing ? '修改刊登' : '刊登賽事'}</span>
        </h1>
      </header>

      <div className={`page evs-page evs-at-${step}`} style={{ '--evs-head': `${headH}px` } as CSSProperties}>
        {/* phone: the steps (and on 卡片內容 the card) stay at the top while the fields scroll under them */}
        <div className={'evs-sticky' + (step === 0 ? ' with-preview' : '')}>
          <Stepper step={step} onBack={go} steps={STEPS} />
          {step === 0 && (
            <section className="evs-preview" aria-label="首頁卡片預覽">
              <p className="evs-lead">審核通過後，我們會將你的比賽刊登於首頁，請事先預覽：</p>
              <EventCard event={preview} preview className={f.image ? '' : 'evs-noimg'} />
            </section>
          )}
        </div>

        {editing?.status === 'rejected' && editing.adminNote && (
          <section className="evs-advice" aria-label="修改建議">
            <b>修改建議</b>
            <p>{editing.adminNote}</p>
          </section>
        )}

        <form className={`evs-body evs-step-${step}`} onSubmit={next} noValidate>
          {step === 0 && (
            <>
              <Card title="卡片內容" sub="公開顯示在首頁" error={error} action={action} className="evs-card">
                <div className="set-field">
                  <span>主視覺 *</span>
                  <button type="button" className={'evs-upload' + (f.image ? ' has' : '')} onClick={() => file.current?.click()} disabled={reading}>
                    {f.image ? <img src={f.image} alt="已選擇的主視覺" /> : <IconPlus width={26} height={26} />}
                    <span>{reading ? '處理中…' : f.image ? '換一張' : '上傳主視覺'}</span>
                  </button>
                  <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden onChange={pick} />
                  <span className="evs-hint">建議橫式或接近 8:7 的圖片</span>
                </div>
                <label className="set-field">
                  <span>主標題 *</span>
                  <input className="evs-input evs-input-big" value={f.title} maxLength={EVENT_LIMITS.title} placeholder="2027 夏日街頭籃球賽" onChange={(e) => set('title', e.target.value)} />
                </label>
                <label className="set-field">
                  <span>附標題（選填）</span>
                  <input className="evs-input" value={f.subtitle} maxLength={EVENT_LIMITS.subtitle} placeholder="Summer Hoops" onChange={(e) => set('subtitle', e.target.value)} />
                </label>
                <div className="set-field">
                  <span>Slogan <small className="evs-small">請輸入賽事標語（選填）</small></span>
                  <input className="evs-input evs-input-display" value={f.tagline1} maxLength={EVENT_LIMITS.tagline} placeholder="HOT COURT," aria-label="Slogan 第一行" onChange={(e) => set('tagline1', e.target.value)} />
                  <input className="evs-input evs-input-display" value={f.tagline2} maxLength={EVENT_LIMITS.tagline} placeholder="COLD BLOOD." aria-label="Slogan 第二行" onChange={(e) => set('tagline2', e.target.value)} />
                </div>
              </Card>
            </>
          )}

          {step === 1 && (
            <Card title="賽事資訊" sub="只有審核人員看得到" error={error} action={action} className="evs-card">
              <label className="set-field">
                <span>賽事連結 *</span>
                <input className="evs-input" type="url" inputMode="url" autoCapitalize="off" value={f.url} placeholder="https://" onChange={(e) => set('url', e.target.value)} />
                <span className="evs-hint">首頁卡片的「了解更多」會開啟這個網址：官網、報名表單或 Instagram 都可以。</span>
              </label>
              <label className="set-field">
                <span>主辦單位 *</span>
                <input className="evs-input" value={f.organizer} maxLength={EVENT_LIMITS.organizer} placeholder="例：夏日街頭籃球協會" onChange={(e) => set('organizer', e.target.value)} />
              </label>
              <label className="set-field">
                <span>聯絡方式 *</span>
                <input className="evs-input" value={f.contact} maxLength={EVENT_LIMITS.contact} placeholder="Email、電話或 Instagram 帳號" onChange={(e) => set('contact', e.target.value)} />
              </label>
              <div className="set-field">
                <div className="set-two">
                  <label className="set-field">
                    <span>比賽開始</span>
                    <input className="evs-input evs-date" type="date" value={f.startsOn} onChange={(e) => set('startsOn', e.target.value)} />
                  </label>
                  <label className="set-field">
                    <span>比賽結束</span>
                    <input className="evs-input evs-date" type="date" value={f.endsOn} min={f.startsOn || undefined} onChange={(e) => set('endsOn', e.target.value)} />
                  </label>
                </div>
                <span className="evs-hint">填了結束日期，過了那天就會自動從首頁下架。</span>
              </div>
              <label className="set-field">
                <span>想對審核說的話</span>
                <textarea className="set-area evs-area" rows={3} value={f.note} maxLength={EVENT_LIMITS.note} placeholder="比賽規模、報名期間、希望刊登到哪天…" onChange={(e) => set('note', e.target.value)} />
              </label>
            </Card>
          )}

          {step === LAST && (
            <Card error={error} action={action} className="summary evs-summary">
              <p className="sum-tip">點任一項目即可修改</p>
              <Editable label="修改卡片內容" onEdit={() => editStep(0)}>
                <h3 className="sum-label">首頁卡片</h3>
                <EventCard event={preview} preview className="evs-sum-card" />
              </Editable>
              <Editable label="修改賽事資訊" onEdit={() => editStep(1)}>
                <h3 className="sum-label">賽事資訊</h3>
                <dl className="evs-facts">
                  <dt>賽事連結</dt><dd>{f.url.trim()}</dd>
                  <dt>主辦單位</dt><dd>{f.organizer.trim()}</dd>
                  <dt>聯絡方式</dt><dd>{f.contact.trim()}</dd>
                  <dt>比賽日期</dt>
                  <dd>{f.startsOn || f.endsOn ? `${f.startsOn ? shortDate(f.startsOn) : '?'} – ${f.endsOn ? shortDate(f.endsOn) : '?'}` : '未填'}</dd>
                  {f.note.trim() && (<><dt>備註</dt><dd>{f.note.trim()}</dd></>)}
                </dl>
              </Editable>
            </Card>
          )}
        </form>
      </div>

      {consenting && <ConsentSheet busy={busy} onAgree={send} onClose={() => setConsenting(false)} />}

      {print && <RallyOverlay phase={print} working="送出審核中" done="已送出審核" failed="沒有送出成功" />}
    </div>
  )
}

/** 送出審核 → 刊登授權: read, tick, then 同意並送出. */
function ConsentSheet({ busy, onAgree, onClose }: { busy: boolean; onAgree: () => void; onClose: () => void }) {
  const [agreed, setAgreed] = useState(false)
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && !busy && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])
  return (
    <div className="sheet-backdrop" onClick={busy ? undefined : onClose}>
      <div className="sheet evs-consent" role="dialog" aria-modal="true" aria-labelledby="evs-consent-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="evs-consent-title">刊登授權</h2>
        <p className="evs-consent-sub">送出前，請確認以下事項：</p>
        <ul className="evs-terms">
          {CONSENTS.map((c) => <li key={c}>{c}</li>)}
        </ul>
        <p className="evs-privacy">
          主視覺我們將只用來顯示於首頁，不會用於其他宣傳、廣告或模型訓練；
          聯絡方式用於我們審核人員聯繫你。撤回或刪除刊登時，圖片會一併刪除。詳見<a href="/privacy.html#events" target="_blank" rel="noreferrer">隱私權政策</a>第五條與<a href="/terms.html#events" target="_blank" rel="noreferrer">服務條款</a>第九條。
        </p>
        <label className={'evs-check' + (agreed ? ' on' : '')}>
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <i aria-hidden>{agreed && <IconCheck width={16} height={16} />}</i>
          我已閱讀並同意以上刊登授權
        </label>
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>取消</button>
          <button type="button" className="btn btn-primary" onClick={onAgree} disabled={!agreed || busy}>{busy ? '送出中…' : '同意並送出'}</button>
        </div>
      </div>
    </div>
  )
}
