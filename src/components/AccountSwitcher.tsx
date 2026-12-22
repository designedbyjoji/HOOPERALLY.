/**
 * 切換帳號 (多帳號): a glass bottom sheet listing every account signed in on this device, opened by a
 * long press on the avatar in the menu (AppNav). Tap one to switch, add another, or sign out of this one.
 * The accounts live in the session cookie on the server (api/_lib/session.ts).
 *
 * It opens with its list already loaded (AppNav fetches while the finger is down), so it appears
 * whole in one move. Signing out asks inside the sheet itself: the list fades to the question.
 * Closing (backdrop, Esc, drag, or after an action) slides it down from wherever it is.
 *
 * The sheet's slide and the backdrop's scrim + blur are one motion: both are CSS transitions with the
 * same duration and ease-out curve (--acct-dur / --acct-ease in index.css), driven by one `phase`.
 * While the sheet is dragged, the scrim and blur thin out with it, so letting go never jumps.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import type { DeviceAccount } from '../lib/accounts'
import { unreadOf } from '../lib/unread'
import { Avatar, useUI } from './ui'
import { IconCheck, IconPlus } from './Icons'
import wordmarkSvg from '../assets/HOOPERALLY..svg'
import dbjSvg from '../assets/DBJ.svg'

/** Pulled down this far (px), or flicked down, the sheet closes. */
const DISMISS_PX = 90
const FLICK_PX_PER_MS = 0.5
/** Length of the open / close motion: keep equal to --acct-dur in index.css. */
const MOTION_MS = 340
/** The backdrop when fully open: scrim darkness and blur radius (px). */
const SCRIM = 0.45
const BLUR = 8

/**
 * Where to be after switching accounts: the same page (個人檔案 shows the new account's), except
 * pages that belong to the previous account: its chat with someone, or editing its game.
 */
function pageAfterSwitch(pathname: string): string | null {
  if (pathname.startsWith('/chat/')) return '/chats'
  const edit = /^\/game\/([^/]+)\/edit$/.exec(pathname)
  if (edit) return `/game/${edit[1]}`
  return null
}

export function AccountSwitcher({ accounts: initial, onClose }: { accounts: DeviceAccount[]; onClose: () => void }) {
  const { me, switchAccount, addAccount, logout } = useStore()
  const { toast } = useUI()
  const nav = useNavigate()
  const { pathname } = useLocation()
  /** After switching: stay on this page when it makes sense for the new account too. */
  const settle = () => {
    const to = pageAfterSwitch(pathname)
    if (to) nav(to, { replace: true })
  }
  const [accounts, setAccounts] = useState(initial)
  const [view, setView] = useState<'list' | 'logout'>('list')
  const [busy, setBusy] = useState<string | null>(null)
  // enter: mounted below the screen, scrim clear → open → closing: back down, scrim clear again
  const [phase, setPhase] = useState<'enter' | 'open' | 'closing'>('enter')
  const closing = phase === 'closing'
  // the sheet's height, measured when a drag starts, to turn the drag distance into how open it is
  const [height, setHeight] = useState(1)
  const [drag, setDrag] = useState(0)
  const [dragging, setDragging] = useState(false)
  const dragFrom = useRef<{ y: number; t: number } | null>(null)

  /** Slide down and away, then unmount; `then` runs once it is gone (a page change, a toast). */
  const close = useCallback(
    (then?: () => void) => {
      setPhase('closing')
      window.setTimeout(() => {
        onClose()
        then?.()
      }, MOTION_MS)
    },
    [onClose],
  )

  // start from the 'enter' styles, then let both transitions run from the next frame
  useEffect(() => {
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => setPhase((p) => (p === 'enter' ? 'open' : p)))
    })
    return () => cancelAnimationFrame(raf)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  if (!me) return null
  // the account on screen first, with its live name and photo; then the others in the order the device keeps them
  const others = accounts.filter((a) => a.id !== me.id)
  const next = others[0]

  const onPick = async (a: DeviceAccount) => {
    if (busy) return
    setBusy(a.id)
    const res = await switchAccount(a.id)
    setBusy(null)
    if (!res.ok) {
      toast(res.error)
      // signed out elsewhere or expired: drop it from the list
      setAccounts((list) => list.filter((x) => x.id !== a.id))
      return
    }
    close(() => {
      settle()
      toast(`已切換到 @${a.handle}`)
    })
  }

  const onAdd = async () => {
    if (busy) return
    setBusy('add')
    const res = await addAccount()
    if (!res.ok) {
      setBusy(null)
      return toast(res.error)
    }
    close(() => nav('/login', { replace: true }))
  }

  const onLogout = async () => {
    if (busy) return
    setBusy('logout')
    const u = await logout()
    close(() => {
      if (u) {
        settle()
        toast(`已切換到 @${u.handle}`)
      } else {
        nav('/login', { replace: true })
      }
    })
  }

  /* drag the top of the sheet down to close it; let go early and it springs back */
  const onDown = (e: ReactPointerEvent) => {
    if (closing) return
    dragFrom.current = { y: e.clientY, t: e.timeStamp }
    setHeight(e.currentTarget.parentElement?.offsetHeight || 1)
    setDragging(true)
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e: ReactPointerEvent) => {
    if (dragFrom.current) setDrag(Math.max(0, e.clientY - dragFrom.current.y))
  }
  const onUp = (e: ReactPointerEvent) => {
    const from = dragFrom.current
    if (!from) return
    dragFrom.current = null
    setDragging(false)
    const flick = drag / Math.max(1, e.timeStamp - from.t) > FLICK_PX_PER_MS
    if (drag > DISMISS_PX || (drag > 20 && flick)) close()
    else setDrag(0)
  }

  // how open it is, 0…1: the backdrop follows the sheet, also while it is dragged
  const progress = phase === 'open' ? 1 - Math.min(1, drag / height) : 0
  const live = dragging && !closing
  const backdropStyle: CSSProperties = {
    backgroundColor: `rgb(0 0 0 / ${(SCRIM * progress).toFixed(3)})`,
    backdropFilter: `blur(${(BLUR * progress).toFixed(2)}px)`,
    WebkitBackdropFilter: `blur(${(BLUR * progress).toFixed(2)}px)`,
  }
  // below the screen before opening and while closing (from wherever the finger left it), else at the drag
  const sheetStyle: CSSProperties = {
    transform: phase === 'open' ? `translateY(${drag}px)` : 'translateY(calc(100% + 32px))',
  }

  // on <body>: the menu it opens from has a backdrop filter, which would trap position: fixed inside it
  return createPortal(
    <div className={'acct-backdrop' + (live ? ' dragging' : '')} style={backdropStyle} onClick={() => close()}>
      <div
        className={'acct-sheet' + (live ? ' dragging' : '')}
        role="dialog"
        aria-modal="true"
        aria-label={view === 'list' ? '切換帳號' : '登出'}
        style={sheetStyle}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="acct-grab" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <span className="acct-handle" aria-hidden />
        </div>

        {/* both views share one spot, so the sheet keeps its height while one fades into the other */}
        <div className="acct-views">
          <div className={'acct-view' + (view === 'list' ? ' shown' : '')} inert={view !== 'list'}>
            <ul className="acct-list">
              <li>
                <button className="acct-row current" onClick={() => close()} aria-current="true">
                  <Avatar user={me} size={56} />
                  <span className="acct-text">
                    <span className="acct-name">{me.handle}</span>
                    <span className="acct-sub">使用中</span>
                  </span>
                  <span className="acct-check" aria-hidden><IconCheck width={16} height={16} /></span>
                </button>
              </li>
              {others.map((a) => {
                const unread = unreadOf(a.id, a.incoming, a.sent)
                return (
                  <li key={a.id}>
                    <button className="acct-row" onClick={() => onPick(a)} disabled={!!busy}>
                      <Avatar user={a} size={56} />
                      <span className="acct-text">
                        <span className="acct-name">{a.handle}</span>
                        {busy === a.id ? (
                          <span className="acct-sub">切換中…</span>
                        ) : unread > 0 ? (
                          <span className="acct-sub"><span className="acct-dot" aria-hidden />{unread} 則未讀訊息</span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                )
              })}
              <li>
                <button className="acct-row" onClick={onAdd} disabled={!!busy}>
                  <span className="acct-plus" aria-hidden><IconPlus width={26} height={26} /></span>
                  <span className="acct-text">
                    <span className="acct-name">{busy === 'add' ? '前往登入…' : '新增帳號'}</span>
                  </span>
                </button>
              </li>
            </ul>
            <button className="acct-pill" onClick={() => setView('logout')} disabled={!!busy}>
              登出 @{me.handle}
            </button>
          </div>

          <div className={'acct-view acct-ask' + (view === 'logout' ? ' shown' : '')} inert={view !== 'logout'}>
            <Avatar user={me} size={72} />
            <h2 className="acct-ask-title">登出 @{me.handle}？</h2>
            <p className="acct-ask-text">
              {next ? `登出後會切換到 @${next.handle}。` : '這台裝置上沒有其他帳號，登出後會回到登入頁。'}
            </p>
            <div className="acct-ask-buttons">
              <button className="acct-pill" onClick={() => setView('list')} disabled={!!busy}>取消</button>
              <button className="acct-pill danger" onClick={onLogout} disabled={!!busy}>
                {busy === 'logout' ? '登出中…' : '登出'}
              </button>
            </div>
          </div>
        </div>

        <div className="hf-marks acct-marks" role="img" aria-label="HOOPERALLY. Designed by Joji presents">
          <img className="hf-wordmark" src={wordmarkSvg} alt="" />
          <span className="hf-divider" aria-hidden />
          <img className="hf-credit" src={dbjSvg} alt="" />
        </div>
      </div>
    </div>,
    document.body,
  )
}
