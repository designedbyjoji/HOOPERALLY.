import { Fragment, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { cancelHandoff, claimHandoff, completeHandoff, dropHandoffToComplete, externalBrowserUrl, googleConfigured, handoffCode, handoffToComplete, inAppBrowser, lineConfigured, pendingHandoff, prepareLine, renderGoogleButton, startLineLogin, takeAuthError } from '../lib/auth'
import { useUI } from '../components/ui'
import { peekReturn } from '../lib/returnTo'
import { BasicInfoSection, HomeAreaSection, IdentitySection, PlayerCard, useProfileForm } from './Profile'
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

  // Load LIFF now, so tapping the LINE button can go straight to LINE (and open the LINE app).
  useEffect(prepareLine, [])

  /** Google refuses to sign in inside other apps' built-in browsers, so send people to a real one. */
  const inApp = inAppBrowser()

  useEffect(() => {
    if (inApp || !googleConfigured || !googleEl.current) return
    renderGoogleButton(googleEl.current, done, toast).catch(() => toast('Google 登入載入失敗，請檢查網路'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Home-screen app: LINE finishes in Safari, so wait here until Safari hands the login back.
  const [waiting, setWaiting] = useState(pendingHandoff)
  const [code, setCode] = useState('')
  useEffect(() => {
    if (!waiting) return
    handoffCode(waiting).then(setCode, () => {})
    let stop = false
    const tick = async () => {
      if (stop || document.visibilityState !== 'visible') return
      try {
        // 'done' reloads the app with LINE's answer, and LINE login finishes on that load
        if ((await claimHandoff(waiting)) === 'done') stop = true
      } catch (e) {
        stop = true
        setWaiting(null)
        setBusy(false)
        toast((e as Error).message)
      }
    }
    tick()
    const t = setInterval(tick, 2000)
    // back from LINE / Safari: check at once instead of on the next tick
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('focus', tick)
    window.addEventListener('pageshow', tick)
    return () => {
      stop = true
      clearInterval(t)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('focus', tick)
      window.removeEventListener('pageshow', tick)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting])
  const stopWaiting = () => {
    cancelHandoff()
    setWaiting(null)
    setBusy(false)
  }

  const notConfigured = (name: string, envName: string) =>
    toast(`尚未設定 ${name} 登入：請在 .env.local 設定 ${envName}（見 README）`)

  const onLine = async () => {
    if (!lineConfigured) return notConfigured('LINE', 'VITE_LIFF_ID')
    setBusy(true)
    try {
      const signedIn = await startLineLogin() // usually redirects to LINE
      if (signedIn) await done()
      else setWaiting(pendingHandoff())
    } catch (e) {
      toast((e as Error).message || 'LINE 登入失敗，請稍後再試')
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <CourtPattern />
      <aside className="auth-brand">
        <div className="auth-brand-hero">
          <img className="auth-wordmark" src={wordmarkSvg} alt="HOOPERALLY." />
          <p className="auth-tagline">球聚，球友集結</p>
        </div>
        <div className="auth-cards" aria-hidden>
          <div className="auth-cards-track">
            {Array.from({ length: 4 }, (_, i) => (
              <Fragment key={i}>
                <div className="auth-quote">
                  不想在社團貼文底下等留言？<br />時間地點、費用一次看清楚，<br />找到最適合你的球局。
                </div>
                <div className="auth-quote">
                  HOOPER (n.) 打籃球的人<br />RALLY (v.) 集結
                </div>
                <div className="auth-quote">
                  你可以在球局頁面看到其他球友的<br />籃球經驗、擅長位置與運動強度，<br />判斷球局是否適合你。
                </div>
                <div className="auth-quote">
                  想在室內球場打球卻擔心場地費太貴？<br />加入球局和球友們一同分擔<br />兼顧興趣和你的荷包！
                </div>
                <div className="auth-quote">
                  一個人打球也不尷尬。<br />開打前先看同場球友戰績與球風標籤，<br />還有專屬球場歌單暖場。
                </div>
                <div className="auth-quote">
                  別讓你的汗水白流。<br />記錄實戰勝率、實戰鞋櫃與球場足跡<br />打造你的專屬 HOOPER 檔案。
                </div>
                <div className="auth-quote">
                  還在十幾個社團刷缺額？<br />打開地圖，今晚附近哪裡缺人<br />一秒直接卡位。
                </div>
              </Fragment>
            ))}
          </div>
        </div>
      </aside>

      <main className="auth-panel">
        <div className="auth-panel-body">
          <h1 className="auth-heading">登入開始打球</h1>

          {/* the buttons stay mounted (hidden) so Google's button is still there after 取消 */}
          {waiting && (
            <div className="auth-handoff" role="status">
              <p>在 LINE 同意登入後，Safari 會打開 HOOPERALLY。在那邊按「確認」，再回到這裡就會自動登入。</p>
              {code && <p className="auth-handoff-code">代碼 <b>{code}</b></p>}
              <button className="btn btn-block btn-line" onClick={onLine}>
                <LineIcon /> 重新開啟 LINE
              </button>
              <button className="auth-handoff-cancel" onClick={stopWaiting}>取消，改用其他方式登入</button>
            </div>
          )}
          <div className={'auth-buttons' + (waiting ? ' is-hidden' : '')}>
            <button className="btn btn-block btn-line" onClick={onLine} disabled={busy}>
              <LineIcon /> {busy ? '前往 LINE…' : '使用 LINE 登入'}
            </button>
            {inApp ? (
              <div className="auth-inapp">
                <p>Google 登入無法在{inApp === 'line' ? ' LINE ' : ' App '}內建瀏覽器使用。</p>
                {inApp === 'line' ? (
                  <a className="btn btn-block btn-google" href={externalBrowserUrl()}>
                    <GoogleIcon /> 用瀏覽器開啟以使用 Google 登入
                  </a>
                ) : (
                  <p>請點右上角「⋯」選單，選擇「在瀏覽器中開啟」。</p>
                )}
              </div>
            ) : googleConfigured ? (
              // Google's own button sits invisibly on top, so it keeps handling the click,
              // but its "sign in as <name>" personalisation never shows.
              <div className="google-wrap">
                <div className="btn btn-block btn-google" aria-hidden>
                  <GoogleIcon /> 使用 Google 帳號登入
                </div>
                <div className="google-overlay">
                  <div ref={googleEl} className="google-slot" />
                </div>
              </div>
            ) : (
              <button className="btn btn-block btn-google" onClick={() => notConfigured('Google', 'VITE_GOOGLE_CLIENT_ID')}>
                <GoogleIcon /> 使用 Google 帳號登入
              </button>
            )}
          </div>

          <p className="auth-legal">
            登入即表示同意我們取得您的 LINE / Google 帳號名稱與大頭貼，用於顯示在球局與個人檔案。登入即代表您同意 HOOPERALLY. <a href="/terms.html">服務條款</a>與<a href="/privacy.html">隱私權政策</a>。
          </p>
        </div>
        <img className="auth-credit" src={dbjSvg} alt="Designed by Joji Co., Ltd presents" />
      </main>
    </div>
  )
}

/** Faint staggered courts behind the login page. */
function CourtPattern() {
  return (
    <svg className="auth-pattern" aria-hidden>
      <defs>
        <pattern id="auth-courts" width="400" height="270" patternUnits="userSpaceOnUse" x="-50" y="-40">
          <image href={courtImg} x="0" y="0" width="160" height="85" />
          <image href={courtImg} x="200" y="135" width="160" height="85" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#auth-courts)" />
    </svg>
  )
}

/**
 * 帳戶申辦: the one-time basketball profile after the first LINE / Google login.
 * Left: the player card, updating as you type. Right: the same fields as 基本資料.
 */
export function Welcome() {
  const { completeProfile, setLocation, location } = useStore()
  const nav = useNavigate()
  const { f, set, problem, patch, pickedLocation, setGpsLoc, preview } = useProfileForm()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const finish = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    if (problem) return setError(problem)
    setError('')
    setSaving(true)
    const r = await completeProfile(patch())
    setSaving(false)
    if (!r.ok) return setError(r.error)
    const picked = pickedLocation()
    if (picked) setLocation(picked)
    nav(peekReturn() ?? '/', { replace: true })
  }

  return (
    <div className="auth-page wel-page">
      <CourtPattern />
      <aside className="wel-brand">
        <div className="wel-card">
          <PlayerCard user={preview} location={f.loc || location.label} own draft />
        </div>
        <div className="wel-sign">
          <img className="wel-wordmark" src={wordmarkSvg} alt="HOOPERALLY." />
          <img className="wel-credit" src={dbjSvg} alt="Designed by Joji Co., Ltd presents" />
        </div>
      </aside>

      <main className="wel-panel">
        <form className="wel-form" onSubmit={finish} noValidate>
          <header className="wel-head">
            <h1 className="wel-title">讓我們先<br />了解你一下。</h1>
            <p className="wel-sub">這些資訊能幫其他球友判斷球局是否適合，之後也可以隱藏。</p>
          </header>

          <div className="wel-preview">
            <PlayerCard user={preview} location={f.loc || location.label} own draft />
          </div>

          <IdentitySection f={f} set={set} />
          <HomeAreaSection f={f} set={set} setGpsLoc={setGpsLoc} />
          <BasicInfoSection f={f} set={set} showToggle={false} />

          {error && <p className="form-error" role="alert">{error}</p>}
          {/* appears once everything is filled in, then floats at the bottom of the screen */}
          {(!problem || saving) && (
            <div className="wel-foot">
              <button type="submit" className="set-save wel-save" disabled={saving}>{saving ? '建立中…' : '確認資料，加入球聚'}</button>
            </div>
          )}
        </form>
      </main>
    </div>
  )
}

/**
 * Safari, opened by LINE for a login that started in the iPhone home-screen app: pass LINE's answer
 * back to the app. Confirming is deliberate: a login link made by someone else would otherwise
 * hand them this LINE account, so the page shows the same code as the app and waits for a tap.
 */
export function HandoffPage() {
  const nav = useNavigate()
  const { toast } = useUI()
  const [h] = useState(handoffToComplete)
  const [code, setCode] = useState('')
  const [state, setState] = useState<'ask' | 'sending' | 'done'>('ask')
  useEffect(() => {
    if (h) handoffCode(h.id).then(setCode, () => {})
  }, [h])

  if (!h) return <Navigate to="/" replace />

  const confirm = async () => {
    setState('sending')
    try {
      await completeHandoff(h)
      dropHandoffToComplete()
      setState('done')
    } catch (e) {
      toast((e as Error).message)
      setState('ask')
    }
  }
  const notMe = () => {
    dropHandoffToComplete()
    nav('/', { replace: true })
  }

  return (
    <div className="auth-page">
      <CourtPattern />
      <main className="auth-panel">
        <div className="auth-panel-body">
          {state === 'done' ? (
            <>
              <h1 className="auth-heading">完成了！</h1>
              <p className="auth-handoff-text">請回到主畫面的 HOOPERALLY App，會自動用 LINE 登入。這個 Safari 頁面可以關掉了。</p>
            </>
          ) : (
            <>
              <h1 className="auth-heading">回到 App 完成登入</h1>
              <p className="auth-handoff-text">
                你剛剛是從主畫面的 HOOPERALLY App 按下 LINE 登入的嗎？確認 App 上顯示的代碼和這裡一樣，再按確認。
              </p>
              {code && <p className="auth-handoff-code">代碼 <b>{code}</b></p>}
              <div className="auth-buttons">
                <button className="btn btn-block btn-line" onClick={confirm} disabled={state === 'sending'}>
                  {state === 'sending' ? '處理中…' : '確認，在 App 登入'}
                </button>
                <button className="auth-handoff-cancel" onClick={notMe}>不是我，取消</button>
              </div>
            </>
          )}
        </div>
        <img className="auth-credit" src={dbjSvg} alt="Designed by Joji Co., Ltd presents" />
      </main>
    </div>
  )
}
