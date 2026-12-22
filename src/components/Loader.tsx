import type { CSSProperties } from 'react'

/**
 * Waiting and arrival animations, all CSS (index.css, "loaders"), so they stay smooth in the iOS /
 * Android app's web view. Every one of them turns into a plain fade (or nothing) when the phone
 * asks for reduced motion.
 *
 *  - <Dribble>: a ball bouncing on its shadow, for real waits (making a picture, a PDF, a video).
 *  - <BallSpin>: a small spinning ball that sits in a button's text ("產生中…").
 *  - <Skeleton*>: grey blocks shaped like the page that is still loading.
 */

/** Plain basketball: an orange circle and its four seams. */
export function Ball({ size = 32 }: { size?: number }) {
  return (
    <svg className="ball-svg" width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="15" fill="#e8772e" />
      <g fill="none" stroke="#2a130b" strokeWidth="1.5" strokeLinecap="round">
        <circle cx="16" cy="16" r="15" />
        <path d="M1 16h30M16 1v30" />
        <path d="M5.4 5.4c3.6 3.2 5.1 6.6 5.1 10.6s-1.5 7.4-5.1 10.6M26.6 5.4c-3.6 3.2-5.1 6.6-5.1 10.6s1.5 7.4 5.1 10.6" />
      </g>
    </svg>
  )
}

/** A ball dribbling on the spot, with an optional line under it. */
export function Dribble({ label, size = 34, className = '' }: { label?: string; size?: number; className?: string }) {
  return (
    <div className={'dribble ' + className} role="status" aria-live="polite">
      <span className="dribble-court" aria-hidden style={{ '--ball': `${size}px` } as CSSProperties}>
        <span className="dribble-ball"><Ball size={size} /></span>
        <span className="dribble-shadow" />
      </span>
      {label && <span className="dribble-label">{label}</span>}
    </div>
  )
}

/** A small turning ball for inside a button, before its "…ing" text. */
export function BallSpin({ size = 16 }: { size?: number }) {
  return (
    <span className="ball-spin" aria-hidden>
      <Ball size={size} />
    </span>
  )
}

/** One grey block. */
export function Skel({ w, h, round, className = '' }: { w?: number | string; h?: number | string; round?: boolean; className?: string }) {
  return <span className={'skel' + (round ? ' round' : '') + (className ? ' ' + className : '')} style={{ width: w, height: h }} aria-hidden />
}

/** 球友檔案 while the person is fetched: avatar, name, stats, a card. */
export function ProfileSkeleton() {
  return (
    <div className="skel-profile" role="status" aria-label="載入中">
      <Skel w={104} h={104} round />
      <Skel w={150} h={22} />
      <Skel w={96} h={14} />
      <div className="skel-row">
        <Skel h={64} />
        <Skel h={64} />
        <Skel h={64} />
      </div>
      <Skel w="100%" h={140} />
      <Skel w="100%" h={92} />
    </div>
  )
}

/** A chat while the other person is fetched: a few bubbles on each side. */
export function ChatSkeleton() {
  return (
    <div className="skel-chat" role="status" aria-label="載入中">
      <div className="skel-chat-head">
        <Skel w={44} h={44} round />
        <Skel w={120} h={16} />
      </div>
      <Skel className="skel-bubble" w="58%" h={40} />
      <Skel className="skel-bubble mine" w="44%" h={40} />
      <Skel className="skel-bubble" w="66%" h={58} />
      <Skel className="skel-bubble mine" w="36%" h={40} />
    </div>
  )
}

/** True when the phone asks for less motion: the animations then end at once. */
export function lessMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * 加入球局 → 球進框: a ball arcs up from the join button into a hoop in the middle of the screen,
 * the net swings, and 已加入！ pops up. Draws over the page without blocking it; the caller removes
 * it after SWISH_MS. The ball passes between the back of the rim and the front, so it drops *through*.
 */
export const SWISH_MS = 1500

export function Swish({ text = '已加入！' }: { text?: string }) {
  return (
    <div className="swish" role="status" aria-live="polite">
      <div className="swish-hoop" aria-hidden>
        <span className="swish-board" />
        <span className="swish-rim-back" />
        <span className="swish-ball"><Ball size={34} /></span>
        <svg className="swish-net" viewBox="0 0 60 44" width="60" height="44">
          <g fill="none" stroke="#f6f3ee" strokeWidth="1.4" strokeLinejoin="round" opacity=".85">
            <path d="M2 2 L10 42 M14 2 L18 42 M30 2 V42 M46 2 L42 42 M58 2 L50 42" />
            <path d="M3 12 H57 M6 24 H54 M9 36 H51" />
          </g>
        </svg>
        <span className="swish-rim-front" />
      </div>
      <p className="swish-text">{text}</p>
    </div>
  )
}
