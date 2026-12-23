import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { externalBrowserUrl, googleConfigured, inAppBrowser, isIosHomeScreenApp, lineConfigured, prepareLine, renderGoogleButton, startLineLogin, takeAuthError } from '../lib/auth'
import { Avatar, useUI } from '../components/ui'
import { fetchAccounts } from '../lib/accounts'
import type { DeviceAccount } from '../lib/accounts'
import { peekReturn } from '../lib/returnTo'
import { forgetLastAccount, lastAccount } from '../lib/lastAccount'
import { playRally } from '../lib/rally'
import { hideLaunchScreen, isNative, platform } from '../lib/native'
import { LoginCancelled, nativeLogin } from '../lib/nativeAuth'
import { AppleLogo } from '../components/Icons'
import { BasicInfoSection, HomeAreaSection, IdentitySection, PlayerCard, useProfileForm } from './Profile'
import wordmarkSvg from '../assets/HOOPERALLY..svg'
import courtImg from '../assets/court.webp'
import dbjSvg from '../assets/DBJ.svg'

/** Brand splash: shown for 1.5 seconds, tap anywhere to skip. */
export function Splash({ onDone }: { onDone?: () => void }) {
  const el = useRef<HTMLButtonElement>(null)
  // the wordmark and court fade out first, so the court animation that follows (CourtIntro) starts on plain red
  const [leaving, setLeaving] = useState(false)
  const leave = useCallback(() => setLeaving(true), [])
  useEffect(() => {
    if (!onDone) return
    const t = setTimeout(leave, 1500)
    return () => clearTimeout(t)
  }, [onDone, leave])
  useEffect(() => {
    if (!leaving || !onDone) return
    const t = setTimeout(onDone, 280)
    return () => clearTimeout(t)
  }, [leaving, onDone])
  // in the app, swap the launch screen (the same picture) for this once its pictures are drawn
  useEffect(() => {
    const imgs = [...(el.current?.querySelectorAll('img') ?? [])]
    Promise.all(imgs.map((i) => i.decode().catch(() => {}))).then(() => requestAnimationFrame(hideLaunchScreen))
  }, [])
  return (
    <button ref={el} className={'splash' + (leaving ? ' leaving' : '')} onClick={onDone ? leave : undefined} aria-label="進入 HOOPERALLY">
      <div className="splash-hero">
        <img className="splash-wordmark" src={wordmarkSvg} alt="HOOPERALLY." />
        <img className="splash-court" src={courtImg} alt="" />
      </div>
      <img className="splash-credit" src={dbjSvg} alt="Designed by Joji presents" />
    </button>
  )
}

function LineIcon({ size = 22 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path fill="currentColor" d="M12 3C6.5 3 2 6.6 2 11c0 3.9 3.5 7.2 8.3 7.9.3.1.8.2.9.5.1.3.1.7 0 1l-.1.9c0 .3-.2 1 .9.6 1.1-.5 6-3.5 8.2-6C21.4 14.3 22 12.7 22 11c0-4.4-4.5-8-10-8zM8.3 13.4H6.4c-.3 0-.5-.2-.5-.5V9.1c0-.3.2-.5.5-.5s.5.2.5.5v3.3h1.4c.3 0 .5.2.5.5s-.2.5-.5.5zm1.9-.5c0 .3-.2.5-.5.5s-.5-.2-.5-.5V9.1c0-.3.2-.5.5-.5s.5.2.5.5v3.8zm4.6 0c0 .2-.1.4-.3.5h-.2c-.2 0-.3-.1-.4-.2l-2-2.7v2.4c0 .3-.2.5-.5.5s-.5-.2-.5-.5V9.1c0-.2.1-.4.3-.5h.2c.2 0 .3.1.4.2l2 2.7V9.1c0-.3.2-.5.5-.5s.5.2.5.5v3.8zm3.1-2.4c.3 0 .5.2.5.5s-.2.5-.5.5h-1.4v.9h1.4c.3 0 .5.2.5.5s-.2.5-.5.5h-1.9c-.3 0-.5-.2-.5-.5V9.1c0-.3.2-.5.5-.5h1.9c.3 0 .5.2.5.5s-.2.5-.5.5h-1.4v.9h1.4z" />
    </svg>
  )
}

function GoogleIcon({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.3V7.1H2.1a11 11 0 0 0 0 9.9z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z" />
    </svg>
  )
}

export function Login() {
  const { refresh, switchAccount } = useStore()
  const { toast } = useUI()
  const nav = useNavigate()
  const googleEl = useRef<HTMLDivElement>(null)
  const googleCardEl = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  /** Which app login sheet is open (iOS / Android app only). */
  const [nativeBusy, setNativeBusy] = useState<'google' | 'line' | 'apple' | null>(null)

  /** The server has set the session cookie; load the account and go on, under the court animation. */
  const done = async () => {
    let error = '登入失敗，請稍後再試'
    const ok = await playRally({ working: '登入中', failed: '登入失敗' }, async () => {
      try {
        const u = await refresh()
        if (!u) return null
        return {
          done: u.profileComplete ? '歡迎回來' : '歡迎加入',
          go: () => nav(u.profileComplete ? '/' : '/welcome', { replace: true }),
        }
      } catch (e) {
        error = (e as Error).message || error
        return null
      }
    })
    if (!ok) toast(error)
  }

  // 多帳號: accounts still signed in on this device (e.g. after 新增帳號), one tap to go back to one
  const [saved, setSaved] = useState<DeviceAccount[]>([])
  const [switching, setSwitching] = useState<string | null>(null)
  useEffect(() => {
    fetchAccounts().then((r) => setSaved(r.accounts), () => {})
  }, [])
  const onSaved = async (a: DeviceAccount) => {
    setSwitching(a.id)
    const res = await switchAccount(a.id)
    setSwitching(null)
    if (!res.ok) {
      toast(res.error)
      setSaved((list) => list.filter((x) => x.id !== a.id))
      return
    }
    await done()
  }

  useEffect(() => {
    const err = takeAuthError()
    if (err) toast(err)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // iPhone home-screen app: no LINE login (see isIosHomeScreenApp). The real app has it again.
  const [showLine] = useState(() => isNative || !isIosHomeScreenApp())
  // Apple requires Sign in with Apple next to other logins in iOS apps.
  const showApple = isNative && platform === 'ios'

  // Load LIFF now, so tapping the LINE button can go straight to LINE (and open the LINE app).
  useEffect(() => {
    if (showLine) prepareLine()
  }, [showLine])

  /** Google refuses to sign in inside other apps' built-in browsers, so send people to a real one. */
  const inApp = isNative ? null : inAppBrowser()

  // 上次登入的帳號: offered again after a full sign-out, if its login works here
  const [last, setLast] = useState(lastAccount)
  const lastUsable = !!last && !saved.some((a) => a.id === last.id) &&
    (last.provider === 'line' ? showLine : last.provider === 'apple' ? showApple : isNative || (!inApp && googleConfigured))

  // Web: Google's own buttons sit invisibly on top of ours (round icon, and the 上次登入 card),
  // so they keep handling the click while its "sign in as <name>" look never shows.
  useEffect(() => {
    if (isNative || inApp || !googleConfigured) return
    const fail = () => toast('Google 登入載入失敗，請檢查網路')
    if (googleEl.current) renderGoogleButton(googleEl.current, done, toast, 'icon').catch(fail)
    if (googleCardEl.current) renderGoogleButton(googleCardEl.current, done, toast).catch(fail)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastUsable])

  const notConfigured = (name: string, envName: string) =>
    toast(`尚未設定 ${name} 登入：請在 .env.local 設定 ${envName}（見 README）`)

  /** The app: open the phone's own login sheet for that provider. */
  const onNative = async (provider: 'google' | 'line' | 'apple') => {
    if (provider === 'line' && !lineConfigured) return notConfigured('LINE', 'VITE_LIFF_ID')
    if (provider === 'google' && !googleConfigured) return notConfigured('Google', 'VITE_GOOGLE_CLIENT_ID')
    setNativeBusy(provider)
    try {
      await nativeLogin(provider)
      await done()
    } catch (e) {
      if (!(e instanceof LoginCancelled)) toast((e as Error).message || '登入失敗，請稍後再試')
    } finally {
      setNativeBusy(null)
    }
  }

  const onLine = async () => {
    if (isNative) return onNative('line')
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
          <h1 className="auth-heading">{saved.length ? '新增帳號' : '登入開始打球'}</h1>

          {/* accounts still signed in here: one tap goes back (多帳號) */}
          {saved.map((a) => (
            <button key={a.id} className="login-card" onClick={() => onSaved(a)} disabled={!!switching}>
              <Avatar user={a} size={48} />
              <span className="login-card-text">
                <b>@{a.handle}</b>
                <span>{switching === a.id ? '切換中…' : '已登入，點一下回到這個帳號'}</span>
              </span>
            </button>
          ))}

          {/* 上次登入的帳號: tapping opens that account's own login */}
          {lastUsable && last && (
            <div className="login-card-wrap">
              {last.provider === 'google' && !isNative ? (
                <div className="login-card google-wrap">
                  <Avatar user={last} size={48} />
                  <span className="login-card-text"><b>@{last.handle}</b><span>上次登入的帳號</span></span>
                  <div className="google-overlay"><div ref={googleCardEl} className="google-slot" /></div>
                </div>
              ) : (
                <button
                  className="login-card"
                  disabled={busy || !!nativeBusy}
                  onClick={() => (last.provider === 'line' ? onLine() : onNative(last.provider))}
                >
                  <Avatar user={last} size={48} />
                  <span className="login-card-text">
                    <b>@{last.handle}</b>
                    <span>{busy || nativeBusy === last.provider ? '登入中…' : '上次登入的帳號'}</span>
                  </span>
                </button>
              )}
              <button className="login-card-forget" aria-label="移除這個帳號紀錄" onClick={() => { forgetLastAccount(); setLast(null) }}>
                <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
              </button>
            </div>
          )}

          <p className="login-or">{saved.length || lastUsable ? '或選擇下列任一方式登入或建立帳號' : '選擇下列任一方式登入或建立帳號'}</p>

          <div className="login-icons">
            {showLine && (
              <button className={'login-icon li-line' + (busy || nativeBusy === 'line' ? ' busy' : '')} onClick={onLine} disabled={busy || !!nativeBusy} aria-label="使用 LINE 登入">
                <LineIcon size={34} />
              </button>
            )}
            {isNative ? (
              <button className={'login-icon li-google' + (nativeBusy === 'google' ? ' busy' : '')} onClick={() => onNative('google')} disabled={!!nativeBusy} aria-label="使用 Google 帳號登入">
                <GoogleIcon size={28} />
              </button>
            ) : inApp === 'line' ? (
              <a className="login-icon li-google" href={externalBrowserUrl()} aria-label="用瀏覽器開啟以使用 Google 登入">
                <GoogleIcon size={28} />
              </a>
            ) : inApp ? (
              <button className="login-icon li-google" onClick={() => toast('Google 登入無法在 App 內建瀏覽器使用：請點右上角「⋯」，選擇「在瀏覽器中開啟」')} aria-label="Google 登入需要用瀏覽器開啟">
                <GoogleIcon size={28} />
              </button>
            ) : googleConfigured ? (
              <div className="login-icon li-google google-wrap">
                <GoogleIcon size={28} />
                <div className="google-overlay login-icon-overlay"><div ref={googleEl} className="google-slot" /></div>
              </div>
            ) : (
              <button className="login-icon li-google" onClick={() => notConfigured('Google', 'VITE_GOOGLE_CLIENT_ID')} aria-label="使用 Google 帳號登入">
                <GoogleIcon size={28} />
              </button>
            )}
            {showApple && (
              <button className={'login-icon li-apple' + (nativeBusy === 'apple' ? ' busy' : '')} onClick={() => onNative('apple')} disabled={!!nativeBusy} aria-label="使用 Apple 登入">
                <AppleLogo size={30} />
              </button>
            )}
          </div>
          {inApp === 'line' && <p className="login-hint">Google 登入需要用瀏覽器開啟，點 G 會自動幫你換到瀏覽器</p>}

          <p className="auth-legal">
            登入即表示同意我們取得您的 {[showLine && 'LINE', 'Google', showApple && 'Apple'].filter(Boolean).join(' / ')} 帳號名稱與大頭貼，用於顯示在球局與個人檔案。登入即代表您同意 HOOPERALLY. <a href="/terms.html">服務條款</a>與<a href="/privacy.html">隱私權政策</a>。
          </p>
        </div>
        <img className="auth-credit" src={dbjSvg} alt="Designed by Joji presents" />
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
          <img className="wel-credit" src={dbjSvg} alt="Designed by Joji presents" />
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
