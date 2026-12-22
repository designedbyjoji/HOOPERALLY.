/**
 * 切換帳號 (多帳號): a bottom sheet listing every account signed in on this device, opened by a long
 * press on the avatar in the menu (AppNav). Tap one to switch, add another, or sign out of this one.
 * The accounts live in the session cookie on the server (api/_lib/session.ts).
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { fetchAccounts } from '../lib/accounts'
import type { DeviceAccount } from '../lib/accounts'
import { unreadOf } from '../lib/unread'
import { Avatar, useUI } from './ui'
import { IconCheck, IconPlus } from './Icons'
import dbjLogo from '../assets/DbJ-logo.svg'

/** Pulled down this far (px), the sheet closes. */
const DISMISS_PX = 90

export function AccountSwitcher({ onClose }: { onClose: () => void }) {
  const { me, switchAccount, addAccount, logout } = useStore()
  const { confirm, toast } = useUI()
  const nav = useNavigate()
  const [accounts, setAccounts] = useState<DeviceAccount[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [drag, setDrag] = useState(0)
  const dragFrom = useRef<number | null>(null)

  useEffect(() => {
    let live = true
    fetchAccounts()
      .then((r) => live && setAccounts(r.accounts))
      .catch(() => live && setAccounts([]))
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!me) return null
  // the account on screen first, with its live name and photo; then the others in the order the device keeps them
  const others = (accounts ?? []).filter((a) => a.id !== me.id)

  const onPick = async (a: DeviceAccount) => {
    if (busy) return
    setBusy(a.id)
    const res = await switchAccount(a.id)
    setBusy(null)
    if (!res.ok) {
      toast(res.error)
      // it was signed out elsewhere or expired: drop it from the list
      setAccounts((list) => list && list.filter((x) => x.id !== a.id))
      return
    }
    onClose()
    nav('/', { replace: true })
    toast(`已切換到 @${a.handle}`)
  }

  const onAdd = async () => {
    if (busy) return
    setBusy('add')
    const res = await addAccount()
    setBusy(null)
    if (!res.ok) return toast(res.error)
    onClose()
    nav('/login', { replace: true })
  }

  const onLogout = async () => {
    if (busy) return
    const next = others[0]
    const sure = await confirm({
      title: `登出 @${me.handle}？`,
      message: next ? `登出後會切換到 @${next.handle}。` : undefined,
      confirmText: '登出',
      danger: true,
    })
    if (!sure) return
    setBusy('logout')
    const u = await logout()
    setBusy(null)
    onClose()
    if (u) {
      nav('/', { replace: true })
      toast(`已切換到 @${u.handle}`)
    } else {
      nav('/login', { replace: true })
    }
  }

  /* drag the top of the sheet down to close it */
  const onDown = (e: ReactPointerEvent) => {
    dragFrom.current = e.clientY
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e: ReactPointerEvent) => {
    if (dragFrom.current !== null) setDrag(Math.max(0, e.clientY - dragFrom.current))
  }
  const onUp = () => {
    if (dragFrom.current === null) return
    dragFrom.current = null
    if (drag > DISMISS_PX) onClose()
    else setDrag(0)
  }

  // on <body>: the menu it opens from has a backdrop filter, which would trap position: fixed inside it
  return createPortal(
    <div className="sheet-backdrop acct-backdrop" onClick={onClose}>
      <div
        className={'acct-sheet' + (drag ? ' dragging' : '')}
        role="dialog"
        aria-modal="true"
        aria-label="切換帳號"
        style={drag ? { transform: `translateY(${drag}px)` } : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="acct-grab" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <span className="acct-handle" aria-hidden />
        </div>

        <ul className="acct-list">
          <li>
            <button className="acct-row" onClick={onClose} aria-current="true">
              <Avatar user={me} size={60} />
              <span className="acct-text">
                <span className="acct-name">{me.handle}</span>
              </span>
              <span className="acct-check" aria-label="目前使用中"><IconCheck width={18} height={18} /></span>
            </button>
          </li>
          {others.map((a) => {
            const unread = unreadOf(a.id, a.incoming, a.sent)
            return (
              <li key={a.id}>
                <button className="acct-row" onClick={() => onPick(a)} disabled={!!busy}>
                  <Avatar user={a} size={60} />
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
          {accounts === null && (
            <li className="acct-loading" aria-live="polite">讀取帳號中…</li>
          )}
          <li>
            <button className="acct-row" onClick={onAdd} disabled={!!busy}>
              <span className="acct-plus" aria-hidden><IconPlus width={30} height={30} /></span>
              <span className="acct-text">
                <span className="acct-name">{busy === 'add' ? '前往登入…' : '新增 HOOPERALLY. 帳號'}</span>
              </span>
            </button>
          </li>
        </ul>

        <button className="acct-logout" onClick={onLogout} disabled={!!busy}>
          {busy === 'logout' ? '登出中…' : `登出 @${me.handle}`}
        </button>

        <img className="acct-brand" src={dbjLogo} alt="Designed by Joji" />
      </div>
    </div>,
    document.body,
  )
}
