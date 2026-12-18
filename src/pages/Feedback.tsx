import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { useUI } from '../components/ui'
import { IconBack } from '../components/Icons'
import dbjSvg from '../assets/DBJ.svg'
import wordmarkSvg from '../assets/HOOPERALLY..svg'

/** The developer's Instagram (Designed by Joji Co., Ltd). */
const INSTAGRAM_URL = 'https://www.instagram.com/jojicoltd'

type Kind = 'idea' | 'bug' | 'other'

/** Keep in step with FEEDBACK_KINDS in api/action.ts. */
const KINDS: { id: Kind; label: string; placeholder: string }[] = [
  { id: 'idea', label: '功能建議', placeholder: '希望 HOOPERALLY. 多一個什麼功能？哪裡用起來不順手？' },
  { id: 'bug', label: '問題回報', placeholder: '在哪個頁面、做了什麼之後出現問題？畫面顯示了什麼？' },
  { id: 'other', label: '其他', placeholder: '想說什麼都可以：合作、球場資訊更正、單純打個招呼…' },
]
const MAX = 1000

/**
 * Also offered as an email link when set (shown under the form). Left empty: only the in-app form.
 * Anything written here is public on the site.
 */
const CONTACT_EMAIL = ''

/**
 * 聯繫開發者 (FEEDBACK): a suggestion or bug report, sent to the developer (管理後台 → 用戶回饋, and a push).
 * The developer can answer in 聊天室, since every message comes from a signed-in player.
 */
export function Feedback() {
  const { sendFeedback } = useStore()
  const nav = useNavigate()
  const { toast, confirm } = useUI()
  const [kind, setKind] = useState<Kind>('idea')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const length = [...body.trim()].length

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!length) return setError('請寫下你想說的話')
    if (length > MAX) return setError(`最多 ${MAX} 字`)
    setError('')
    setBusy(true)
    const r = await sendFeedback(kind, body.trim())
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setBody('')
    setSent(true)
    toast('已送出，謝謝你的回饋！')
  }

  const back = async () => {
    if (!length || (await confirm({ title: '放棄還沒送出的內容？', confirmText: '放棄', cancelText: '繼續寫', danger: true }))) {
      if (history.length > 1) nav(-1)
      else nav('/me')
    }
  }

  return (
    <div className="set-page">
      <header className="gmap-head set-head">
        <button type="button" className="gmap-back" onClick={back} aria-label="返回"><IconBack width={26} height={26} /></button>
        <h1 className="gmap-title">
          <span className="wordmark">FEEDBACK</span>
          <span className="gmap-sub">聯繫開發者</span>
        </h1>
      </header>

      <form className="page set-body fb-body" onSubmit={submit} noValidate>
        <section className="fb-dev" aria-label="開發者">
          {/* the same pair as the 關於 page's footer */}
          <div className="hf-marks fb-marks">
            <img className="hf-wordmark" src={wordmarkSvg} alt="HOOPERALLY." />
            <span className="hf-divider" aria-hidden />
            <img className="hf-credit" src={dbjSvg} alt="Designed by Joji Co., Ltd presents" />
          </div>
          <p className="fb-intro">
            HOOPERALLY. 由 Designed by Joji 獨立設計與開發，你的每一則意見都會被看到。
            想要的功能、遇到的問題、哪裡不好用，都歡迎直接告訴我。
          </p>
          <p className="fb-follow">關注 Designed by Joji Co., Ltd</p>
          <a className="fb-ig" href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <rect x="3" y="3" width="18" height="18" rx="5" />
              <circle cx="12" cy="12" r="4.2" />
              <circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none" />
            </svg>
            @jojicoltd
          </a>
        </section>

        <div className="fb-main">
        {sent && (
          <section className="set-card fb-sent" role="status">
            <b>收到了，謝謝你！</b>
            <span>需要更多細節時，我會在聊天室私訊你。還有想說的，可以繼續寫下一則。</span>
          </section>
        )}

        <section className="set-card fb-card">
          <fieldset className="set-group">
            <legend className="set-label">類型</legend>
            <div className="set-choices fb-kinds">
              {KINDS.map((k) => (
                <button type="button" key={k.id} className={'set-choice' + (kind === k.id ? ' on' : '')} aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>
                  {k.label}
                </button>
              ))}
            </div>
          </fieldset>

          <label className="set-field fb-field">
            <span>內容</span>
            <textarea
              className="set-area fb-area"
              rows={7}
              value={body}
              maxLength={MAX + 200}
              placeholder={KINDS.find((k) => k.id === kind)!.placeholder}
              onChange={(e) => { setBody(e.target.value); setSent(false); setError('') }}
            />
          </label>
          <span className={'fb-count' + (length > MAX ? ' over' : '')}>{length} / {MAX}</span>
          {kind === 'bug' && <span className="set-hint fb-hint">送出時會一併附上你的裝置與瀏覽器資訊，方便找出問題。</span>}
        </section>

        <div className="set-foot">
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="set-save" disabled={busy || !length}>{busy ? '送出中…' : '送出'}</button>
        </div>

        {CONTACT_EMAIL && (
          <p className="fb-mail">
            也可以寄信到 <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('HOOPERALLY. 意見回饋')}`}>{CONTACT_EMAIL}</a>
          </p>
        )}
        </div>

        <p className="fb-copy">© 2026 Designed by Joji Co., Ltd. All Rights Reserved.</p>
      </form>
    </div>
  )
}
