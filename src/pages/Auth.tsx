import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { googleConfigured, lineConfigured, renderGoogleButton, startLineLogin, takeAuthError } from '../lib/auth'
import type { Gender, Intensity, Position } from '../types'
import { GENDER_LABEL, INTENSITY_HINT, INTENSITY_LABEL, POSITION_LABEL } from '../lib/utils'
import { Avatar, Logo, useUI } from '../components/ui'
import wordmarkSvg from '../assets/HOOPERALLY..svg'
import courtImg from '../assets/court.webp'
import dbjSvg from '../assets/DBJ.svg'

/** Brand splash: shown for 3 seconds, tap anywhere to skip. */
export function Splash({ onDone }: { onDone?: () => void }) {
  useEffect(() => {
    if (!onDone) return
    const t = setTimeout(onDone, 3000)
    return () => clearTimeout(t)
  }, [onDone])
  return (
    <button className="splash" onClick={onDone} aria-label="進入 HOOPERALLY">
      <div className="splash-hero">
        <img className="splash-wordmark" src={wordmarkSvg} alt="HOOPERALLY." />
        <img className="splash-court" src={courtImg} alt="" />
      </div>
      <img className="splash-credit" src={dbjSvg} alt="Designed by Joji Co., Ltd presents" />
    </button>
  )
}

function LineIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
      <path fill="currentColor" d="M12 3C6.5 3 2 6.6 2 11c0 3.9 3.5 7.2 8.3 7.9.3.1.8.2.9.5.1.3.1.7 0 1l-.1.9c0 .3-.2 1 .9.6 1.1-.5 6-3.5 8.2-6C21.4 14.3 22 12.7 22 11c0-4.4-4.5-8-10-8zM8.3 13.4H6.4c-.3 0-.5-.2-.5-.5V9.1c0-.3.2-.5.5-.5s.5.2.5.5v3.3h1.4c.3 0 .5.2.5.5s-.2.5-.5.5zm1.9-.5c0 .3-.2.5-.5.5s-.5-.2-.5-.5V9.1c0-.3.2-.5.5-.5s.5.2.5.5v3.8zm4.6 0c0 .2-.1.4-.3.5h-.2c-.2 0-.3-.1-.4-.2l-2-2.7v2.4c0 .3-.2.5-.5.5s-.5-.2-.5-.5V9.1c0-.2.1-.4.3-.5h.2c.2 0 .3.1.4.2l2 2.7V9.1c0-.3.2-.5.5-.5s.5.2.5.5v3.8zm3.1-2.4c.3 0 .5.2.5.5s-.2.5-.5.5h-1.4v.9h1.4c.3 0 .5.2.5.5s-.2.5-.5.5h-1.9c-.3 0-.5-.2-.5-.5V9.1c0-.3.2-.5.5-.5h1.9c.3 0 .5.2.5.5s-.2.5-.5.5h-1.4v.9h1.4z" />
    </svg>
  )
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
      <path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.3V7.1H2.1a11 11 0 0 0 0 9.9z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z" />
    </svg>
  )
}

export function Login() {
  const { refresh } = useStore()
  const { toast } = useUI()
  const nav = useNavigate()
  const googleEl = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)

  /** The server has set the session cookie; load the account and go on. */
  const done = async () => {
    try {
      const u = await refresh()
      if (u) nav(u.profileComplete ? '/' : '/welcome', { replace: true })
      else toast('登入失敗，請稍後再試')
    } catch (e) {
      toast((e as Error).message)
    }
  }

  useEffect(() => {
    const err = takeAuthError()
    if (err) toast(err)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!googleConfigured || !googleEl.current) return
    renderGoogleButton(googleEl.current, done, toast).catch(() => toast('Google 登入載入失敗，請檢查網路'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const notConfigured = (name: string, envName: string) =>
    toast(`尚未設定 ${name} 登入：請在 .env.local 設定 ${envName}（見 README）`)

  const onLine = async () => {
    if (!lineConfigured) return notConfigured('LINE', 'VITE_LIFF_ID')
    setBusy(true)
    try {
      const signedIn = await startLineLogin() // usually redirects to LINE
      if (signedIn) await done()
    } catch (e) {
      toast((e as Error).message || 'LINE 登入失敗，請稍後再試')
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <aside className="auth-brand" aria-hidden>
        <div className="auth-brand-court" />
        <div className="auth-brand-text">
          <Logo size={44} />
          <p>不用在社團貼文底下等留言。<br />時間、地點、強度、費用一次看清楚，<br />找到適合你的球局。</p>
        </div>
      </aside>

      <main className="auth-card">
        <div className="auth-hero">
          <Logo size={30} />
          <p className="muted">球聚 · 把找球局變簡單</p>
        </div>

        <h1 className="auth-title">登入開始打球</h1>
        <p className="muted small">首次登入會自動建立帳號，不需要另外註冊。</p>

        <div className="auth-buttons">
          <button className="btn btn-block btn-line" onClick={onLine} disabled={busy}>
            <LineIcon /> {busy ? '前往 LINE…' : '使用 LINE 登入'}
          </button>
          {googleConfigured ? (
            <div ref={googleEl} className="google-slot" />
          ) : (
            <button className="btn btn-block btn-google" onClick={() => notConfigured('Google', 'VITE_GOOGLE_CLIENT_ID')}>
              <GoogleIcon /> 使用 Google 登入
            </button>
          )}
        </div>

        <p className="auth-legal muted small">
          登入即表示你同意我們取得你的 LINE / Google 名稱與大頭貼，用於顯示在球局與個人檔案。我們不會代你發文。登入即代表你同意<a href="/terms.html">服務條款</a>與<a href="/privacy.html">隱私權政策</a>。
        </p>
      </main>
    </div>
  )
}

const POSITIONS: Position[] = ['G', 'F', 'C']
const INTENSITIES: Intensity[] = ['high', 'mid', 'low']
const GENDERS: Gender[] = ['male', 'female', 'other']

/** One-time basketball profile after the first LINE / Google login. */
export function Welcome() {
  const { completeProfile } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [f, setF] = useState({
    displayName: me.displayName,
    gender: me.gender,
    height: '',
    weight: '',
    positions: me.positions,
    intensity: me.intensity,
  })
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }))

  const finish = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    const height = Number(f.height)
    const weight = Number(f.weight)
    if (!f.displayName.trim()) return setError('請輸入你希望被稱呼的名字')
    if (!(height >= 120 && height <= 230)) return setError('請輸入 120–230 之間的身高')
    if (!(weight >= 30 && weight <= 200)) return setError('請輸入 30–200 之間的體重')
    if (f.positions.length === 0) return setError('請至少選擇一個擅長位置')
    setSaving(true)
    const r = await completeProfile({ ...f, height, weight })
    setSaving(false)
    if (!r.ok) return setError(r.error)
    nav('/', { replace: true })
  }

  const providerName = me.provider === 'line' ? 'LINE' : me.provider === 'google' ? 'Google' : ''

  return (
    <div className="screen auth narrow">
      <div className="auth-top">
        <Logo size={16} />
      </div>
      <div className="welcome-id">
        <Avatar user={me} size={56} />
        <div>
          <div className="bold">{me.displayName}</div>
          {providerName && <div className="muted small">已透過 {providerName} 登入{me.email ? ` · ${me.email}` : ''}</div>}
        </div>
      </div>
      <h1 className="auth-title">讓我們先<br />了解你一下。</h1>
      <p className="muted small">— 這些資訊能幫其他球友判斷球局是否適合，之後也可以隱藏</p>

      <form className="stack" onSubmit={finish}>
        <label className="field">
          <span>你希望我們如何稱呼你？</span>
          <input value={f.displayName} onChange={(e) => set('displayName', e.target.value)} maxLength={20} required />
        </label>
        <div className="grid-2">
          <label className="field big-num">
            <span>你的身高？</span>
            <div className="unit-input">
              <input inputMode="numeric" value={f.height} onChange={(e) => set('height', e.target.value.replace(/\D/g, ''))} placeholder="180" required />
              <em>cm</em>
            </div>
          </label>
          <label className="field big-num">
            <span>你的體重？</span>
            <div className="unit-input">
              <input inputMode="numeric" value={f.weight} onChange={(e) => set('weight', e.target.value.replace(/\D/g, ''))} placeholder="75" required />
              <em>kg</em>
            </div>
          </label>
        </div>
        <fieldset className="field">
          <legend>你的擅長位置？（可複選）</legend>
          <div className="seg">
            {POSITIONS.map((p) => {
              const on = f.positions.includes(p)
              return (
                <button type="button" key={p} className={on ? 'on' : ''} aria-pressed={on}
                  onClick={() => set('positions', on ? f.positions.filter((x) => x !== p) : [...f.positions, p])}>
                  {POSITION_LABEL[p]} <b>{p}</b>
                </button>
              )
            })}
          </div>
        </fieldset>
        <fieldset className="field">
          <legend>你平常的運動強度？</legend>
          <div className="choice-list">
            {INTENSITIES.map((i) => (
              <button type="button" key={i} className={'choice ' + (f.intensity === i ? 'on' : '')} aria-pressed={f.intensity === i} onClick={() => set('intensity', i)}>
                <span className={`dot dot-${i}`} />
                <b>{INTENSITY_LABEL[i]}</b>
                <span className="muted small">{INTENSITY_HINT[i]}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="field">
          <legend>性別</legend>
          <div className="seg">
            {GENDERS.map((g) => (
              <button type="button" key={g} className={f.gender === g ? 'on' : ''} onClick={() => set('gender', g)} aria-pressed={f.gender === g}>
                {GENDER_LABEL[g]}
              </button>
            ))}
          </div>
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" type="submit">確認，開始找球局</button>
      </form>
    </div>
  )
}
