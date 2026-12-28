import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import type { Court, Game, Intensity, User } from '../types'
import { useStore } from '../lib/store'
import { courtOf, userOf } from '../lib/selectors'
import { useUnreadCount } from '../lib/unread'
import { AccountSwitcher } from './AccountSwitcher'
import { accountsForSwitcher, prefetchAccounts } from '../lib/accounts'
import type { DeviceAccount } from '../lib/accounts'
import { haptic } from '../lib/haptics'
import { distanceKm, formatDate, formatKm, INTENSITY_LABEL, MAX_PLAYERS } from '../lib/utils'
import { FigmaBill100, FigmaPerson, IconBack, IconBill, IconCoin, IconCalendar, IconHomeSolid, IconLock, IconMapSolid, IconPin, IconWalkie } from './Icons'

/* ---------- Brand ---------- */

export function Logo({ size = 18 }: { size?: number }) {
  return (
    <span className="logo" style={{ fontSize: size }} aria-label="HOOPERALLY.">
      HO
      <svg viewBox="0 0 24 24" width="0.9em" height="0.9em" aria-hidden className="logo-ball">
        <circle cx="12" cy="12" r="10" fill="var(--accent)" />
        <path d="M2 12h20M12 2v20M5 5c3.8 3.6 3.8 10.4 0 14M19 5c-3.8 3.6-3.8 10.4 0 14" stroke="var(--bg)" strokeWidth="1.6" fill="none" />
      </svg>
      PERALLY<span className="logo-dot">.</span>
    </span>
  )
}

/* ---------- Avatar ---------- */

export function Avatar({ user, size = 40, ring = false }: { user: Pick<User, 'displayName' | 'avatarUrl' | 'avatarHue'>; size?: number; ring?: boolean }) {
  // keyed by the photo: a new one starts over (loading, not broken)
  return <AvatarFace key={user.avatarUrl ?? ''} user={user} size={size} ring={ring} />
}

function AvatarFace({ user, size, ring }: { user: Pick<User, 'displayName' | 'avatarUrl' | 'avatarHue'>; size: number; ring: boolean }) {
  const initial = [...user.displayName][0] ?? '?'
  const [broken, setBroken] = useState(false)
  // A new photo (e.g. just saved) takes a moment to download: shimmer until it's in, then fade it in.
  // An image already in the browser's cache is complete at once, so it shows without the shimmer.
  const [phase, setPhase] = useState<'loading' | 'in' | 'ready'>('loading')
  const imgRef = useCallback((el: HTMLImageElement | null) => {
    if (el?.complete && el.naturalWidth) setPhase('ready')
  }, [])
  if (user.avatarUrl && !broken) {
    return (
      <img
        ref={imgRef}
        className={'avatar' + (ring ? ' avatar-ring' : '') + (phase === 'loading' ? ' avatar-loading' : phase === 'in' ? ' avatar-in' : '')}
        src={user.avatarUrl}
        width={size}
        height={size}
        alt=""
        referrerPolicy="no-referrer"
        onLoad={() => setPhase((p) => (p === 'loading' ? 'in' : p))}
        onError={() => setBroken(true)}
      />
    )
  }
  return (
    <span
      className={'avatar' + (ring ? ' avatar-ring' : '')}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        background: `linear-gradient(140deg, hsl(${user.avatarHue} 70% 58%), hsl(${(user.avatarHue + 40) % 360} 65% 38%))`,
      }}
      aria-hidden
    >
      {initial}
    </span>
  )
}

/* ---------- Court art (placeholder for court photos) ---------- */

export function CourtArt({ court, height = 150, className = '' }: { court: Court; height?: number; className?: string }) {
  const h = court.hue
  return (
    <div
      className={'court-art ' + className}
      style={{
        height,
        background: court.indoor
          ? `radial-gradient(120% 90% at 50% 0%, hsl(${h} 60% 45% / .55), transparent 60%), linear-gradient(180deg, #2b2b2b, #3a2a1c 55%, #6b4423)`
          : `radial-gradient(120% 90% at 50% 0%, hsl(${h} 55% 55% / .5), transparent 60%), linear-gradient(180deg, #23313a, #2a3a2e 55%, #33523c)`,
      }}
      role="img"
      aria-label={`${court.name}${court.indoor ? '（室內）' : '（戶外）'}`}
    >
      <svg viewBox="0 0 200 100" preserveAspectRatio="none" className="court-lines" aria-hidden>
        <path d="M0 100 L40 55 L160 55 L200 100" />
        <path d="M70 55 L60 100 M130 55 L140 100" />
        <ellipse cx="100" cy="80" rx="34" ry="12" />
      </svg>
      <span className="court-tag">{court.indoor ? '室內' : '戶外'}</span>
    </div>
  )
}

/* ---------- Badges ---------- */

export function IntensityBadge({ level }: { level: Intensity }) {
  return <span className={`badge badge-${level}`}>{INTENSITY_LABEL[level]}</span>
}

/** 私人球局's mark: a lock and PRIVATE, on its tickets, map card and info card. */
export function PrivateTag({ className = '' }: { className?: string }) {
  return (
    <span className={'private-tag ' + className} title="私人球局：只有發起人的好友能在球局地圖看到">
      <IconLock width={13} height={13} strokeWidth={2.2} aria-hidden />
      PRIVATE
    </span>
  )
}

export function CountBadge({ game }: { game: Game }) {
  const full = game.playerIds.length >= game.capacity
  return (
    <span className={'badge ' + (full ? 'badge-full' : 'badge-count')}>
      {full ? '已額滿' : `${game.playerIds.length} / ${game.capacity}`}
    </span>
  )
}

/** The fee drawn as NT$ bills and coins (e.g. 200 → two 100s). */
export function Money({ amount }: { amount: number }) {
  const parts: number[] = []
  let left = amount
  for (const d of [1000, 500, 100, 50, 10, 5, 1]) {
    while (left >= d && parts.length < 6) {
      parts.push(d)
      left -= d
    }
  }
  return (
    <div className="money" aria-hidden>
      {parts.map((d, i) => (d === 100 ? <FigmaBill100 key={i} /> : d > 100 ? <IconBill key={i} value={d} /> : <IconCoin key={i} value={d} />))}
      {left > 0 && <span className="money-more">…</span>}
    </div>
  )
}

/** One person per seat: empty seats grey first, joined players white last. "不限人數" shows at least 10. */
export function Seats({ game }: { game: Game }) {
  const joined = game.playerIds.length
  const seats = game.capacity < MAX_PLAYERS ? game.capacity : Math.max(joined, 10)
  const empty = Math.max(0, seats - joined)
  return (
    <span className={'people seats' + (seats > 10 ? ' many' : '')} aria-hidden>
      {Array.from({ length: seats }, (_, i) => (
        <span key={i} className={i < empty ? 'seat' : 'seat on'}><FigmaPerson /></span>
      ))}
    </span>
  )
}

export function FeeText({ fee }: { fee: number }) {
  return <>{fee > 0 ? `$${fee} / 人` : '免費'}</>
}

/* ---------- Layout ---------- */

export function TopBar({
  title,
  right,
  back = true,
  transparent = false,
}: {
  title?: ReactNode
  right?: ReactNode
  back?: boolean
  transparent?: boolean
}) {
  const nav = useNavigate()
  return (
    <header className={'topbar' + (transparent ? ' topbar-transparent' : '')}>
      <div className="topbar-side">
        {back && (
          <button className="icon-btn" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} aria-label="返回">
            <IconBack />
          </button>
        )}
      </div>
      <div className="topbar-title">{title}</div>
      <div className="topbar-side topbar-right">{right}</div>
    </header>
  )
}

/**
 * One navigation, three frames (see index.css):
 * phone = floating glass tab bar (icons only) · tablet = icon rail · desktop = sidebar with labels.
 */
export function AppNav({ hideOnPhone }: { hideOnPhone: boolean }) {
  const { db, me } = useStore()
  const unread = useUnreadCount(db, me?.id ?? '')
  // 切換帳號: long press (or right click) on the avatar. The list is fetched while the finger is down,
  // so the sheet opens complete in one move rather than growing as accounts arrive.
  const [switcher, setSwitcher] = useState<DeviceAccount[] | null>(null)
  const closeSwitcher = useCallback(() => setSwitcher(null), [])
  const openSwitcher = useCallback(() => {
    accountsForSwitcher().then(setSwitcher)
  }, [])
  const longPress = useLongPress(prefetchAccounts, () => {
    haptic()
    openSwitcher()
  })
  const items = [
    { to: '/', label: '主頁', icon: <IconHomeSolid width={30} height={30} />, end: true },
    { to: '/explore', label: '球局地圖', icon: <IconMapSolid width={32} height={32} /> },
    { to: '/chats', label: '訊息', aria: unread ? `訊息，${unread} 則未讀` : undefined, icon: <IconWalkie width={20} height={31} />, badge: unread },
  ]
  // One glass pill that slides to whichever item is active, instead of each item drawing its own.
  const { pathname } = useLocation()
  const listRef = useRef<HTMLDivElement>(null)
  const pillRef = useRef<HTMLSpanElement>(null)
  const placed = useRef(false)
  const place = useCallback((animate: boolean) => {
    const list = listRef.current
    const pill = pillRef.current
    if (!list || !pill) return
    const el = list.querySelector<HTMLElement>('.nav-item.active')
    if (!el || !el.offsetWidth) {
      pill.style.opacity = '0'
      placed.current = false
      return
    }
    // the first placement (and resizes) jump straight there; route changes glide
    const glide = animate && placed.current
    if (!glide) pill.style.transition = 'none'
    pill.style.opacity = '1'
    pill.style.width = el.offsetWidth + 'px'
    pill.style.height = el.offsetHeight + 'px'
    pill.style.transform = `translate(${el.offsetLeft}px, ${el.offsetTop}px)`
    if (!glide) {
      void pill.offsetWidth
      pill.style.transition = ''
    }
    placed.current = true
  }, [])
  useLayoutEffect(() => place(true), [pathname, me?.id, place])
  // Re-place without animating only when the menu itself changes size (window resize, breakpoint).
  // ResizeObserver also fires once right after observe(): that first call must not cut a glide short.
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    let last = ''
    const ro = new ResizeObserver(() => {
      const size = `${list.offsetWidth}x${list.offsetHeight}`
      if (size === last) return
      const first = last === ''
      last = size
      if (!first) place(false)
    })
    ro.observe(list)
    return () => ro.disconnect()
  }, [place])
  return (
    <nav className={'app-nav' + (hideOnPhone ? ' phone-hidden' : '')} aria-label="主選單">
      <Link to="/" className="app-nav-brand" aria-label="HOOPERALLY 首頁">
        <span className="wordmark">HOOPER.<br />RALLY.</span>
      </Link>
      <div className="app-nav-items" ref={listRef}>
        <span className="nav-pill" ref={pillRef} aria-hidden />
        {items.map((it) => (
          <NavLink key={it.to} to={it.to} end={it.end} aria-label={it.aria ?? it.label} className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}
            onClick={(e) => {
              // already on this page (e.g. 主頁 scrolled down): tapping it again goes back to the top, like iOS tab bars
              if (pathname !== it.to) return
              e.preventDefault()
              window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
            }}>
            {it.icon}
            <span className="nav-label">{it.label}</span>
            {!!it.badge && <span className="nav-badge" aria-hidden>{it.badge > 9 ? '9+' : it.badge}</span>}
          </NavLink>
        ))}
        {me && (
          <NavLink
            to="/me"
            end
            aria-label="個人檔案（長按可切換帳號）"
            aria-haspopup="dialog"
            className={({ isActive }) => 'nav-item nav-me' + (isActive ? ' active' : '')}
            {...longPress.handlers}
            onClick={(e) => longPress.consumed() && e.preventDefault()}
            onContextMenu={(e) => {
              e.preventDefault()
              // a touch long press already opened it (Android also sends contextmenu); this is the mouse's right click
              if (e.nativeEvent instanceof PointerEvent && e.nativeEvent.pointerType !== 'mouse') return
              if (!longPress.pressed()) prefetchAccounts()
              openSwitcher()
            }}
          >
            <Avatar user={me} size={36} />
            <span className="nav-label">{me.displayName}</span>
          </NavLink>
        )}
      </div>
      {switcher && me && <AccountSwitcher accounts={switcher} onClose={closeSwitcher} />}
    </nav>
  )
}

/** How long a press must be held to count as a long press. */
const LONG_PRESS_MS = 450

/**
 * Long press on something that also has a tap action (a link): `onStart` when the finger goes down
 * (to start loading what the long press will show), `onLong` once it has stayed down LONG_PRESS_MS
 * without moving; the click that follows is then ignored (consumed()).
 */
function useLongPress(onStart: () => void, onLong: () => void) {
  const timer = useRef<number | undefined>(undefined)
  const start = useRef<{ x: number; y: number } | null>(null)
  const fired = useRef(false)
  const cancel = () => {
    clearTimeout(timer.current)
    start.current = null
  }
  return {
    handlers: {
      onPointerDown: (e: ReactPointerEvent) => {
        if (e.button !== 0) return
        fired.current = false
        start.current = { x: e.clientX, y: e.clientY }
        onStart()
        clearTimeout(timer.current)
        timer.current = window.setTimeout(() => {
          fired.current = true
          start.current = null
          onLong()
        }, LONG_PRESS_MS)
      },
      onPointerMove: (e: ReactPointerEvent) => {
        const s = start.current
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancel()
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
    },
    /** A finger is down right now (a fetch has started). */
    pressed: () => start.current !== null,
    /** True (once) when the click now arriving ends a long press. */
    consumed: () => {
      const f = fired.current
      fired.current = false
      return f
    },
  }
}

/** Two-line Dela Gothic heading, e.g. HOOPER. / RALLY. or CREATE. / GAME. */
export function PageHead({ lines, label, right }: { lines: [string, string?]; label?: string; right?: ReactNode }) {
  // The fade under the heading only shows once content has scrolled under it.
  const [scrolled, setScrolled] = useState(() => window.scrollY > 0)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 0)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return (
    <header className={'page-head' + (scrolled ? ' scrolled' : '')}>
      <h1 className="wordmark" aria-label={label}>
        {lines[0]}
        {lines[1] && (
          <>
            <br />
            {lines[1]}
          </>
        )}
      </h1>
      {right}
    </header>
  )
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="toggle-field">
      <span>{label}</span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className={'toggle' + (on ? ' on' : '')} onClick={() => onChange(!on)}>
        <i />
      </button>
    </label>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

/* ---------- Game cards ---------- */

export function GameCard({ game, showDistance = true }: { game: Game; showDistance?: boolean }) {
  const { db, location } = useStore()
  const court = courtOf(db, game)
  const host = userOf(db, game.hostId)
  return (
    <Link to={`/game/${game.id}`} className="game-card">
      <CourtArt court={court} height={130} />
      <div className="game-card-body">
        <div className="game-card-title">{game.title}</div>
        <div className="game-card-meta">
          <IconPin width={14} height={14} />
          {court.name}
          {showDistance && <span className="muted">· {formatKm(distanceKm(location, court))}</span>}
        </div>
        <div className="game-card-meta">
          <IconCalendar width={14} height={14} />
          {formatDate(game.date)} {game.startTime}–{game.endTime}
        </div>
        <div className="game-card-foot">
          <IntensityBadge level={game.intensity} />
          <CountBadge game={game} />
          <span className="fee-chip">
            <FeeText fee={game.fee} />
          </span>
          {host && (
            <span className="game-card-host" title={`發起人：${host.displayName}`}>
              <Avatar user={host} size={26} />
            </span>
          )}
        </div>
      </div>
    </Link>
  )
}

/** Compact row used for "upcoming" lists, records and chat invites. */
export function GameRow({ game, children, to }: { game: Game; children?: ReactNode; to?: string }) {
  const { db } = useStore()
  const court = courtOf(db, game)
  return (
    <Link to={to ?? `/game/${game.id}`} className="game-row">
      <div className="game-row-text">
        <div className="game-row-title">{game.title}</div>
        <div className="game-row-sub">{court.name}</div>
        {children}
        <div className="game-row-sub">
          {formatDate(game.date)} {game.startTime}–{game.endTime}
        </div>
      </div>
      <CourtArt court={court} height={56} className="game-row-thumb" />
    </Link>
  )
}

/* ---------- Dialogs & toasts ---------- */

interface ConfirmOptions {
  title: string
  message?: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
  /** Information only: one button (confirmText), no cancel. */
  alert?: boolean
}

interface UIApi {
  confirm: (o: ConfirmOptions) => Promise<boolean>
  toast: (text: string) => void
}

const UIContext = createContext<UIApi | null>(null)

export function UIProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null)
  // the toast drops in from the top, stays a moment, then slides back up (`leaving`) before it goes
  const [toastMsg, setToastMsg] = useState<{ text: string; leaving: boolean } | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  const confirmBtn = useRef<HTMLButtonElement>(null)

  const confirm = useCallback(
    (o: ConfirmOptions) => new Promise<boolean>((resolve) => setDialog({ ...o, resolve })),
    [],
  )
  const toast = useCallback((text: string) => {
    // a new one while one shows just swaps the text in place, and stops it leaving
    setToastMsg({ text, leaving: false })
    clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => {
      setToastMsg((t) => t && { ...t, leaving: true })
      toastTimer.current = window.setTimeout(() => setToastMsg(null), 420)
    }, 2400)
  }, [])

  const close = (v: boolean) => {
    dialog?.resolve(v)
    setDialog(null)
  }

  useEffect(() => {
    if (!dialog) return
    confirmBtn.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog])

  return (
    <UIContext.Provider value={{ confirm, toast }}>
      {children}
      {dialog && (
        <div className="sheet-backdrop" onClick={() => close(false)}>
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="dlg-title">{dialog.title}</h2>
            {dialog.message && <p>{dialog.message}</p>}
            {/* Cancel left, confirm right — per user-test feedback. */}
            <div className="btn-pair">
              {!dialog.alert && (
                <button className="btn btn-ghost" onClick={() => close(false)}>
                  {dialog.cancelText ?? '取消'}
                </button>
              )}
              <button ref={confirmBtn} className={'btn ' + (dialog.danger ? 'btn-danger' : 'btn-primary')} onClick={() => close(true)}>
                {dialog.confirmText ?? '確認'}
              </button>
            </div>
          </div>
        </div>
      )}
      {toastMsg && (
        <div className={'toast' + (toastMsg.leaving ? ' leaving' : '')} role="status">
          {toastMsg.text}
        </div>
      )}
    </UIContext.Provider>
  )
}

export function useUI(): UIApi {
  const u = useContext(UIContext)
  if (!u) throw new Error('useUI must be used inside <UIProvider>')
  return u
}

/**
 * For pages with a white header: paints the page behind the status bar white while mounted, so the
 * browser's top bar (and iOS Safari's blurred edge under it) doesn't tint the header dark red.
 */
export function useLightChrome() {
  useLayoutEffect(() => {
    const root = document.documentElement
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    const prev = { root: root.style.background, body: document.body.style.background, theme: meta?.content }
    root.style.background = '#fff'
    document.body.style.background = '#fff'
    if (meta) meta.content = '#ffffff'
    return () => {
      root.style.background = prev.root
      document.body.style.background = prev.body
      if (meta && prev.theme) meta.content = prev.theme
    }
  }, [])
}
