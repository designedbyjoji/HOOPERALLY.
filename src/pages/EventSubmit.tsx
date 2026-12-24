import { useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import type { EventSubmission } from '../lib/store'
import { useUI } from '../components/ui'
import { IconBack, IconCheck, IconPlus } from '../components/Icons'
import { EventCard } from '../components/EventCard'
import { EVENT_LIMITS, prepareEventImage, shortDate } from '../lib/events'
import type { EventStatus, MyEventListing } from '../types'

type Form = Omit<EventSubmission, 'consent'>

const EMPTY: Form = {
  title: '', subtitle: '', tagline1: '', tagline2: '', image: '', url: '',
  organizer: '', contact: '', startsOn: '', endsOn: '', note: '',
}

/** What the organizer agrees to before sending (see public/privacy.html 第五條, terms.html 第九條). */
const CONSENTS = [
  '我是這場比賽的主辦單位，或已取得主辦單位同意代為刊登。',
  '同意 HOOPERALLY. 在首頁「打個比賽？」展示這場比賽的標題（主標題＋附標題）、Slogan、主視覺與賽事連結，並為顯示需要縮放、裁切主視覺。',
  '主視覺與文字是主辦單位有權使用的內容；圖中可辨識的人物已同意入鏡並公開展示。',
  '了解送出後需經審核，HOOPERALLY. 可決定是否刊登，並在比賽結束或內容不適當時下架。',
]

const STATUS: Record<EventStatus, string> = { pending: '審核中', approved: '已刊登', rejected: '未通過', ended: '已下架' }

/**
 * 刊登賽事 (/events/new): an organizer asks for a card on Home's「打個比賽？」, free for now.
 * The card is previewed live as they type; an admin approves it in 管理後台. Their earlier ones,
 * with where each stands, are listed under the form.
 */
export function EventSubmit() {
  const { db, submitEvent, withdrawEvent } = useStore()
  const nav = useNavigate()
  const { toast, confirm } = useUI()
  const [f, setF] = useState<Form>(EMPTY)
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const mine = db.myEvents ?? []
  const touched = Object.values(f).some((v) => v)

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((prev) => ({ ...prev, [k]: v }))
    setError('')
    setSent(false)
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

  const missing = (): string => {
    if (!f.image) return '請上傳比賽主視覺'
    if (!f.title.trim()) return '請填寫主標題'
    if (!/^https:\/\/\S+\.\S+/.test(f.url.trim())) return '賽事連結需為 https:// 開頭的網址'
    if (!f.organizer.trim()) return '請填寫主辦單位'
    if (!f.contact.trim()) return '請留下聯絡方式，審核時才找得到你'
    if (f.startsOn && f.endsOn && f.endsOn < f.startsOn) return '結束日期不能早於開始日期'
    if (!agreed) return '請先閱讀並同意刊登授權'
    return ''
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const why = missing()
    if (why) return setError(why)
    setBusy(true)
    const r = await submitEvent({ ...f, url: f.url.trim(), consent: true })
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setF(EMPTY)
    setAgreed(false)
    setSent(true)
    toast('已送出，審核通過後會刊登在首頁')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const withdraw = async (ev: MyEventListing) => {
    const live = ev.status === 'approved'
    const ok = await confirm({
      title: live ? `把「${ev.title}」從首頁撤下？` : ev.status === 'pending' ? `撤回「${ev.title}」？` : `刪除「${ev.title}」？`,
      message: '這則刊登與它的主視覺會一併刪除，無法復原。',
      confirmText: live ? '撤下' : ev.status === 'pending' ? '撤回' : '刪除',
      danger: true,
    })
    if (!ok) return
    const r = await withdrawEvent(ev.id)
    toast(r.ok ? '已刪除' : r.error)
  }

  const back = async () => {
    if (!touched || (await confirm({ title: '放棄還沒送出的刊登？', confirmText: '放棄', cancelText: '繼續填', danger: true }))) {
      if (history.length > 1) nav(-1)
      else nav('/')
    }
  }

  const preview = {
    title: f.title.trim() || '你的比賽主標題',
    subtitle: f.subtitle.trim() || (f.title ? '' : '附標題'),
    tagline1: f.tagline1.trim() || (f.title ? '' : 'YOUR SLOGAN,'),
    tagline2: f.tagline2.trim() || (f.title ? '' : 'SECOND LINE.'),
    image: f.image,
    url: '',
  }

  return (
    <div className="set-page">
      <header className="gmap-head set-head">
        <button type="button" className="gmap-back" onClick={back} aria-label="返回"><IconBack width={26} height={26} /></button>
        <h1 className="gmap-title">
          <span className="wordmark">LIST YOUR GAME</span>
          <span className="gmap-sub">刊登賽事</span>
        </h1>
      </header>

      <form className="page set-body evs-body" onSubmit={submit} noValidate>
        <div className="evs-side">
          <section className="evs-intro">
            <span className="evs-free">目前免費</span>
            <h2 className="evs-head">讓更多球友看到你的比賽</h2>
            <p className="evs-lead">
              送出後由我們審核，通過後會刊登在首頁「打個比賽？」，球友點「了解更多」就會到你的賽事頁面報名。
              比賽結束後自動下架。
            </p>
          </section>

          <section className="evs-preview" aria-label="首頁卡片預覽">
            <span className="set-label">首頁預覽</span>
            <EventCard event={preview} preview className={f.image ? '' : 'evs-noimg'} />
          </section>

          {sent && (
            <section className="set-card fb-sent" role="status">
              <b>已送出，謝謝！</b>
              <span>審核結果會用推播通知你，也可以在下方「我的刊登」看到進度。</span>
            </section>
          )}
        </div>

        <div className="evs-main">
          <section className="set-card evs-card">
            <h3 className="evs-card-title">卡片內容 <small>公開顯示在首頁</small></h3>

            <div className="set-field">
              <span>主視覺 *</span>
              <button type="button" className={'evs-upload' + (f.image ? ' has' : '')} onClick={() => file.current?.click()} disabled={reading}>
                {f.image ? <img src={f.image} alt="已選擇的主視覺" /> : <IconPlus width={26} height={26} />}
                <span>{reading ? '處理中…' : f.image ? '換一張' : '上傳主視覺'}</span>
              </button>
              <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden onChange={pick} />
              <span className="set-hint evs-hint">建議橫式或接近 8:7 的圖片，畫面重點放中間偏下；字會壓在圖片上方，避免主視覺本身文字太多。</span>
            </div>

            <label className="set-field">
              <span>主標題 *</span>
              <input className="evs-input evs-input-big" value={f.title} maxLength={EVENT_LIMITS.title} placeholder="2027 夏日街頭籃球賽" onChange={(e) => set('title', e.target.value)} />
            </label>
            <label className="set-field">
              <span>附標題</span>
              <input className="evs-input" value={f.subtitle} maxLength={EVENT_LIMITS.subtitle} placeholder="Summer Hoops" onChange={(e) => set('subtitle', e.target.value)} />
            </label>
            <div className="set-field">
              <span>Slogan <small className="evs-small">兩行，英文大寫最好看</small></span>
              <input className="evs-input evs-input-display" value={f.tagline1} maxLength={EVENT_LIMITS.tagline} placeholder="HOT COURT," aria-label="Slogan 第一行" onChange={(e) => set('tagline1', e.target.value)} />
              <input className="evs-input evs-input-display" value={f.tagline2} maxLength={EVENT_LIMITS.tagline} placeholder="COLD BLOOD." aria-label="Slogan 第二行" onChange={(e) => set('tagline2', e.target.value)} />
            </div>
            <label className="set-field">
              <span>賽事連結 *</span>
              <input className="evs-input" type="url" inputMode="url" autoCapitalize="off" value={f.url} placeholder="https://" onChange={(e) => set('url', e.target.value)} />
              <span className="set-hint evs-hint">「了解更多」會開啟這個網址：官網、報名表單或 Instagram 都可以。</span>
            </label>
          </section>

          <section className="set-card evs-card">
            <h3 className="evs-card-title">賽事資訊 <small>只有審核人員看得到</small></h3>
            <label className="set-field">
              <span>主辦單位 *</span>
              <input className="evs-input" value={f.organizer} maxLength={EVENT_LIMITS.organizer} placeholder="例：夏日街頭籃球協會" onChange={(e) => set('organizer', e.target.value)} />
            </label>
            <label className="set-field">
              <span>聯絡方式 *</span>
              <input className="evs-input" value={f.contact} maxLength={EVENT_LIMITS.contact} placeholder="Email、電話或 Instagram 帳號" onChange={(e) => set('contact', e.target.value)} />
            </label>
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
            <span className="set-hint evs-hint">填了結束日期，過了那天就會自動從首頁下架。</span>
            <label className="set-field">
              <span>想對審核說的話</span>
              <textarea className="set-area evs-area" rows={3} value={f.note} maxLength={EVENT_LIMITS.note} placeholder="比賽規模、報名期間、希望刊登到哪天…" onChange={(e) => set('note', e.target.value)} />
            </label>
          </section>

          <section className="set-card evs-card evs-consent">
            <h3 className="evs-card-title">刊登授權</h3>
            <ul className="evs-terms">
              {CONSENTS.map((c) => <li key={c}>{c}</li>)}
            </ul>
            <p className="evs-privacy">
              主視覺會存放在我們的雲端圖片空間（Vercel Blob），只用來顯示這張首頁卡片，不會用於其他宣傳、廣告或模型訓練；
              聯絡方式只給審核人員聯繫你。撤回或刪除刊登時，圖片會一併刪除。詳見<a href="/privacy.html#events" target="_blank" rel="noreferrer">隱私權政策</a>第五條與<a href="/terms.html#events" target="_blank" rel="noreferrer">服務條款</a>第九條。
            </p>
            <label className={'evs-check' + (agreed ? ' on' : '')}>
              <input type="checkbox" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setError('') }} />
              <i aria-hidden>{agreed && <IconCheck width={16} height={16} />}</i>
              我已閱讀並同意以上刊登授權
            </label>
          </section>

          <div className="set-foot">
            {error && <p className="form-error" role="alert">{error}</p>}
            <button type="submit" className="set-save" disabled={busy || reading}>{busy ? '送出中…' : '送出審核'}</button>
          </div>

          {mine.length > 0 && (
            <section className="evs-mine">
              <h3 className="evs-card-title">我的刊登</h3>
              {mine.map((ev) => (
                <div key={ev.id} className="evs-item">
                  <img src={ev.image} alt="" />
                  <div className="evs-item-main">
                    <b>{ev.title}</b>
                    <span>
                      <em className={'evs-status ' + ev.status}>{STATUS[ev.status]}</em>
                      {ev.endsOn ? `刊登到 ${shortDate(ev.endsOn)}` : ev.subtitle}
                    </span>
                    {ev.adminNote && (ev.status === 'rejected' || ev.status === 'ended') && <span className="evs-note">{ev.adminNote}</span>}
                  </div>
                  <button type="button" className="evs-remove" onClick={() => withdraw(ev)}>
                    {ev.status === 'pending' ? '撤回' : ev.status === 'approved' ? '撤下' : '刪除'}
                  </button>
                </div>
              ))}
            </section>
          )}
        </div>
      </form>
    </div>
  )
}
