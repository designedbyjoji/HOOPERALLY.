/**
 * The two cards the app puts up by itself, one at a time and at most one per visit (each time the app comes
 * back on screen):
 *
 * - 球局評分: once a game the player was in has ended (up to 7 days after), with at least one other player,
 *   「為這場球局評分」(1–5 basketballs), then「認識新球友」: the game's other players, to friend several at once.
 *   Only the latest such game is asked; ✕ means not that one (api/action.ts rateGame with score null).
 *   30 minutes after the end a push asks too (api/action.ts ratePrompt), opening 通知, where each game not yet
 *   rated is listed and opens this card (askToRate).
 * - 評價我們: after the player's 3rd 球局評分, then at most every 90 days until they say they like it
 *   (db.appReviewDue, api/_lib/state.ts). In the iOS app this is Apple's own rating window, never our card, as the
 *   App Store requires. Our card is for the web, and for 設定與動態 → 評價我們: 是 → thanks (and in the iOS app, a way to review it on the App Store); 否 → what they'd change, sent to 管理後台 as 用戶回饋 (kind app).
 *
 * Only over the main pages, never while a tool, a form or a chat is open.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { matchPath, useLocation } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { friendStatus, userOf } from '../lib/selectors'
import { gameEnd } from '../lib/utils'
import type { DB, Game, User } from '../types'
import { Avatar, useUI } from './ui'
import { IconCheck, IconClose } from './Icons'
import wordmarkSvg from '../assets/HOOPERALLY..svg'
import dbjSvg from '../assets/DBJ.svg'

/**
 * The App Store's id for HOOPERALLY. (the digits in its apps.apple.com link). In the iOS app, 評價我們's 是
 * also offers to review it there; elsewhere it only thanks the player.
 */
const APP_STORE_ID = '6850366150'
const onAppStore = Capacitor.getPlatform() === 'ios'
/** Apple's own rating window (ios/App/App/AppReview.swift). */
const appReview = registerPlugin<{ request: () => Promise<void> }>('AppReview')

/** 球局評分: how long after a game ends it is still asked (as the server's RATE_WITHIN_S). */
const RATE_WITHIN_MS = 7 * 86_400_000
/** 球局評分: what each score means, under the basketballs. */
const SCORE_LABEL = ['很差', '不佳', '尚可', '良好', '極佳']
/** The pages these cards may come up over. */
const PROMPT_PAGES = ['/', '/explore', '/me', '/me/records', '/chats', '/notifications', '/game/:id', '/user/:id', '/admin']

/** Whether a card already came up on this visit: only one per visit, the next waits until the app is opened again. */
let shownThisVisit = false
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') shownThisVisit = false
  })
}

/**
 * The game to ask about: the latest one `meId` played in that has ended (in the last 7 days, with someone else in
 * it), unless that one is already rated or closed. Older games are never asked about, even when not rated.
 */
function gameToRate(db: DB, meId: string, now: number, skip: Set<string>): Game | null {
  if (!db.ratedGames) return null // a server from before 球局評分
  let latest: Game | null = null
  let latestEnd = 0
  for (const g of db.games) {
    if (!g.playerIds.includes(meId) || g.playerIds.length < 2) continue
    const end = gameEnd(g).getTime()
    if (end > now || now - end > RATE_WITHIN_MS || end < latestEnd) continue
    latest = g
    latestEnd = end
  }
  if (!latest || db.ratedGames.includes(latest.id) || skip.has(latest.id)) return null
  return latest
}

/** The clock, ticking every minute: a game ending while the app is open is asked about then. */
function useMinute(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000)
    const onVisible = () => document.visibilityState === 'visible' && setNow(Date.now())
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return now
}

/** preview: opened from 管理後台 to look at it; nothing is sent. */
type Open = { kind: 'game'; game: Game; preview?: boolean } | { kind: 'app'; preview?: boolean } | null

const PREVIEW_EVENT = 'hooperally:preview-prompt'

const RATE_EVENT = 'hooperally:ask-to-rate'

/** 通知 → 為球局評分: put this game's card up now (any game not yet rated, not only the latest). */
export function askToRate(gameId: string) {
  window.dispatchEvent(new CustomEvent(RATE_EVENT, { detail: gameId }))
}

/** 管理後台: put a card up now to look at it (on the admin's own latest game), sending nothing. */
export function previewPrompt(kind: 'game' | 'app') {
  window.dispatchEvent(new CustomEvent(PREVIEW_EVENT, { detail: kind }))
}

/** 設定與動態 → 評價我們: the real 評價我們 card, asked for by the player (the answer is kept, as when it comes up by itself). */
export function openAppReview() {
  window.dispatchEvent(new CustomEvent(PREVIEW_EVENT, { detail: 'review' }))
}

/** The admin's latest game with someone else in it (else any of theirs), for the preview. */
function latestGame(db: DB, meId: string): Game | null {
  const mine = db.games.filter((g) => g.playerIds.includes(meId)).sort((a, b) => gameEnd(b).getTime() - gameEnd(a).getTime())
  return mine.find((g) => g.playerIds.length > 1 && gameEnd(g).getTime() <= Date.now()) ?? mine.find((g) => g.playerIds.length > 1) ?? mine[0] ?? null
}

/** Decides which card (if any) comes up, and shows it. In the app shell, once signed in. */
export function RatingPrompts() {
  const { db, rateGame, answerAppReview } = useStore()
  const me = useMe()
  const { pathname } = useLocation()
  const now = useMinute()
  // games closed or rated on this device, before the server's answer comes back
  const [handled, setHandled] = useState<Set<string>>(() => new Set())
  const [open, setOpen] = useState<Open>(null)

  const onPromptPage = PROMPT_PAGES.some((p) => matchPath({ path: p, end: true }, pathname))
  const due = useMemo(() => gameToRate(db, me.id, now, handled), [db, me.id, now, handled])
  const appDue = !!db.appReviewDue
  // a new function on every render: through a ref, so it doesn't restart the wait below
  const answerRef = useRef(answerAppReview)
  useEffect(() => { answerRef.current = answerAppReview })

  useEffect(() => {
    const onPreview = (e: Event) => {
      const kind = (e as CustomEvent<'game' | 'app' | 'review'>).detail
      if (kind === 'review') return setOpen({ kind: 'app' })
      if (kind === 'app') return setOpen({ kind: 'app', preview: true })
      const game = latestGame(db, me.id)
      if (game) setOpen({ kind: 'game', game, preview: true })
    }
    const onAsk = (e: Event) => {
      const game = db.games.find((g) => g.id === (e as CustomEvent<string>).detail)
      if (!game || handled.has(game.id)) return
      shownThisVisit = true
      setOpen({ kind: 'game', game })
    }
    window.addEventListener(PREVIEW_EVENT, onPreview)
    window.addEventListener(RATE_EVENT, onAsk)
    return () => {
      window.removeEventListener(PREVIEW_EVENT, onPreview)
      window.removeEventListener(RATE_EVENT, onAsk)
    }
  }, [db, me.id, handled])

  useEffect(() => {
    if (open || shownThisVisit || !onPromptPage || me.suspended) return
    if (!due && !appDue) return
    // a moment after the page settles (and after the court animation on opening the app)
    const t = window.setTimeout(() => {
      if (shownThisVisit) return
      shownThisVisit = true
      if (due) return setOpen({ kind: 'game', game: due })
      if (!onAppStore) return setOpen({ kind: 'app' })
      // iOS never says whether its window appeared or what was answered: kept as 'dismiss', so asked again in 90 days
      appReview.request().then(() => answerRef.current('dismiss'), () => {})
    }, 1200)
    return () => clearTimeout(t)
  }, [open, onPromptPage, due, appDue, me.suspended])

  const close = () => setOpen(null)
  if (open?.kind === 'game') {
    const game = open.game
    return (
      <GameRatingCard
        key={game.id}
        game={game}
        preview={open.preview}
        onRated={async (score) => {
          if (open.preview) return { ok: true }
          setHandled((s) => new Set(s).add(game.id))
          return rateGame(game.id, score)
        }}
        onClose={close}
      />
    )
  }
  if (open?.kind === 'app') {
    return <AppReviewCard preview={open.preview} onAnswer={open.preview ? async () => {} : answerAppReview} onClose={close} />
  }
  return null
}

/* ---------- the card ---------- */

/** The dark card these share: ✕ top-left, the title in the middle, an optional green ✓ top-right, HOOPERALLY. at the foot. */
export function PromptCard({ title, onClose, ok, children, className = '' }: {
  title: string
  onClose: () => void
  /** the ✓: what it does, and whether it can be pressed yet */
  ok?: { label: string; onClick: () => void; disabled?: boolean }
  children: ReactNode
  className?: string
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="sheet-backdrop rp-backdrop">
      <section className={'rp-card ' + className} role="dialog" aria-modal="true" aria-labelledby="rp-title">
        <header className="rp-head">
          <button type="button" className="rp-close" onClick={onClose} aria-label="關閉"><IconClose width={30} height={30} /></button>
          <h2 id="rp-title">{title}</h2>
          {ok && (
            <button type="button" className="glass-circle rp-ok" onClick={ok.onClick} disabled={ok.disabled} aria-label={ok.label}>
              <IconCheck width={26} height={26} strokeWidth={2.4} />
            </button>
          )}
        </header>
        {children}
        <footer className="rp-foot"><span className="mini-mark" aria-hidden>HOOPERALLY.</span></footer>
      </section>
    </div>
  )
}

/* ---------- 球局評分 → 認識新球友 ---------- */

/** 球局評分 shown for a host (profile, game page): their average from 3 scores on, else null. */
export function hostRating(user: Pick<User, 'stats'> | null | undefined): string | null {
  const s = user?.stats
  return s && (s.ratings ?? 0) >= 3 && typeof s.rating === 'number' ? s.rating.toFixed(1) : null
}

/** A basketball, seams across: filled white when scored, outlined when not. */
export function Ball({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 48 48" width="100%" height="100%" aria-hidden>
      <g transform="rotate(-40 24 24)" fill="none" strokeLinecap="round">
        <circle cx="24" cy="24" r="21.5" fill={on ? '#fff' : 'none'} stroke="#fff" strokeWidth={on ? 0 : 2} />
        <g stroke={on ? 'var(--rp-card)' : '#fff'} strokeWidth={on ? 3.4 : 2}>
          <path d="M24 2.5v43M2.5 24h43" />
          <path d="M10.5 7.4C16.7 12.3 19.4 18 19.4 24s-2.7 11.7-8.9 16.6" />
          <path d="M37.5 7.4C31.3 12.3 28.6 18 28.6 24s2.7 11.7 8.9 16.6" />
        </g>
      </g>
    </svg>
  )
}

function GameRatingCard({ game, preview = false, onRated, onClose }: {
  game: Game
  preview?: boolean
  onRated: (score: number | null) => Promise<{ ok: boolean }>
  onClose: () => void
}) {
  const { db } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const host = userOf(db, game.hostId)
  const [score, setScore] = useState(0)
  const [step, setStep] = useState<'rate' | 'friends'>('rate')

  // the game's other players, as they joined; not anyone blocked
  const players = useMemo(() => {
    const blocked = new Set((db.blocked ?? []).map((b) => b.id))
    return game.playerIds
      .filter((id) => id !== me.id && !blocked.has(id))
      .map((id) => userOf(db, id))
      .filter((u): u is User => !!u)
    // the list stays as it was when the card opened, even as friend requests change db
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id])

  // ✕ before rating: not asked about this game again
  const skip = () => {
    void onRated(null)
    onClose()
  }

  const send = () => {
    if (!score) return
    void onRated(score).then((r) => !r.ok && toast('評分送出失敗，請稍後再試'))
    if (players.length) setStep('friends')
    else {
      toast('感謝你的評分')
      onClose()
    }
  }

  if (step === 'friends') return <MeetPlayersCard game={game} players={players} preview={preview} onClose={onClose} />

  return (
    <PromptCard title="為這場球局評分" onClose={skip} ok={{ label: '送出評分', onClick: send, disabled: !score }} className="rp-rate">
      <div className="rp-body">
        <h3 className="rp-game">{game.title}</h3>
        {host && (
          <p className="rp-host">
            <span>發起人：</span>
            <b className="ellipsis">{host.id === me.id ? '你' : host.displayName}</b>
            <Avatar user={host} size={26} />
          </p>
        )}
      </div>
      <div className="rp-balls" role="radiogroup" aria-label="評分">
        {SCORE_LABEL.map((label, i) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={score === i + 1}
            aria-label={`${i + 1} 分，${label}`}
            className={'rp-ball' + (i < score ? ' on' : '')}
            onClick={() => setScore(i + 1)}
          >
            <Ball on={i < score} />
            <small aria-hidden>{score === i + 1 ? label : ''}</small>
          </button>
        ))}
      </div>
    </PromptCard>
  )
}

/** A person with a plus: not friends yet. */
const IconAddFriend = () => (
  <svg width={30} height={30} viewBox="0 0 30 30" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
    <circle cx="12.5" cy="9.5" r="5.5" />
    <path d="M3 26.5c0-5.2 4.2-9.2 9.5-9.2 1.6 0 3 .3 4.3 1M23.5 17.5v9M19 22h9" />
  </svg>
)
/** A filled circle with a tick: friends (or marked to be). */
const IconFriendCheck = () => (
  <svg width={30} height={30} viewBox="0 0 30 30" aria-hidden>
    <circle cx="15" cy="15" r="13" fill="currentColor" />
    <path d="m9.5 15.3 3.7 3.7 7.3-7.6" fill="none" stroke="var(--rp-card)" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)
/** An hourglass: asked, waiting for them to accept. */
const IconWaiting = () => (
  <svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M6 2.5h12M6 21.5h12M7.5 2.5v3.6c0 1 .4 1.9 1.1 2.6L12 12l3.4-3.3c.7-.7 1.1-1.6 1.1-2.6V2.5M7.5 21.5v-3.6c0-1 .4-1.9 1.1-2.6L12 12l3.4 3.3c.7.7 1.1 1.6 1.1 2.6v3.6" />
  </svg>
)

function MeetPlayersCard({ game, players, preview, onClose }: { game: Game; players: User[]; preview: boolean; onClose: () => void }) {
  const { db, addGameFriends } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const [busy, setBusy] = useState(false)

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  // ✓: send them all at once; with none marked, it just closes
  const done = async () => {
    if (busy) return
    if (!picked.size) return onClose()
    if (preview) {
      toast(`預覽：會送出 ${picked.size} 個好友邀請`)
      return onClose()
    }
    setBusy(true)
    const r = await addGameFriends(game.id, [...picked])
    setBusy(false)
    if (!r.ok) return toast(r.error)
    toast(r.value ? `已送出 ${r.value} 個好友邀請` : '感謝你的評分')
    onClose()
  }

  return (
    <PromptCard title="認識新球友" onClose={onClose} ok={{ label: busy ? '送出中' : picked.size ? `送出 ${picked.size} 個好友邀請` : '完成', onClick: done, disabled: busy }} className="rp-meet">
      <p className="rp-note">這場球局的球友，點選後按右上角送出好友邀請。</p>
      <ul className="rp-players">
        {players.map((u) => {
          const status = friendStatus(db, me.id, u.id)
          const on = picked.has(u.id)
          return (
            <li key={u.id}>
              <Avatar user={u} size={44} />
              <span className="rp-name ellipsis">{u.displayName}</span>
              {status === 'friends' ? (
                <span className="rp-mark is-friend" title="已是好友" aria-label="已是好友"><IconFriendCheck /></span>
              ) : status === 'outgoing' ? (
                <span className="rp-mark waiting" title="已送出邀請" aria-label="已送出邀請，等待對方確認"><IconWaiting /></span>
              ) : (
                <button
                  type="button"
                  className={'rp-mark rp-add' + (on ? ' on' : '')}
                  aria-pressed={on}
                  aria-label={(status === 'incoming' ? '接受好友邀請：' : '加為好友：') + u.displayName}
                  onClick={() => toggle(u.id)}
                >
                  {on ? <IconFriendCheck /> : <IconAddFriend />}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </PromptCard>
  )
}

/* ---------- 評價我們 ---------- */

export const IconThumbUp = () => (
  <svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M7 10v11.5" />
    <path d="M15 5.9 14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 8a2 2 0 0 1-1.9 1.4H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9Z" />
  </svg>
)
const IconThumbDown = () => (
  <svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M17 14V2.5" />
    <path d="M9 18.1 10 14H4.2a2 2 0 0 1-1.9-2.6l2.3-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.8a2 2 0 0 0-1.8 1.1L12 22a3.1 3.1 0 0 1-3-3.9Z" />
  </svg>
)

function AppReviewCard({ preview = false, onAnswer, onClose }: {
  preview?: boolean
  onAnswer: (answer: 'up' | 'down' | 'dismiss') => Promise<unknown>
  onClose: () => void
}) {
  const { sendFeedback } = useStore()
  const { toast } = useUI()
  const [step, setStep] = useState<'ask' | 'thanks' | 'store' | 'feedback'>('ask')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  const answer = (up: boolean) => {
    void onAnswer(up ? 'up' : 'down')
    setStep(up ? (onAppStore ? 'store' : 'thanks') : 'feedback')
  }
  const dismiss = () => {
    if (step === 'ask') void onAnswer('dismiss')
    onClose()
  }
  const sendText = async () => {
    if (busy) return
    if (!text.trim()) return onClose()
    if (preview) {
      toast('預覽：意見不會送出')
      return onClose()
    }
    setBusy(true)
    const r = await sendFeedback('app', text.trim())
    setBusy(false)
    if (!r.ok) return toast(r.error)
    toast('已收到你的意見，謝謝')
    onClose()
  }

  if (step === 'feedback') {
    return (
      <PromptCard title="評價我們" onClose={onClose} ok={{ label: busy ? '送出中' : '送出意見', onClick: sendText, disabled: busy || !text.trim() }} className="rp-app">
        <div className="rp-body">
          <p className="rp-lead">很抱歉沒有讓你滿意。</p>
          <p className="rp-sub">請告訴我們哪裡需要改善，我們會認真參考每一則意見。</p>
          <textarea
            className="rp-text"
            rows={4}
            maxLength={1000}
            placeholder="例如：找不到合適的球局、通知太頻繁、畫面操作不順暢…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="你的意見"
          />
        </div>
      </PromptCard>
    )
  }

  return (
    <PromptCard title="評價我們" onClose={dismiss} className="rp-app">
      <div className="rp-body">
        <div className="hf-marks rp-marks">
          <img className="hf-wordmark" src={wordmarkSvg} alt="HOOPERALLY." />
          <span className="hf-divider" aria-hidden />
          <img className="hf-credit" src={dbjSvg} alt="Designed by Joji presents" />
        </div>
        {step === 'ask' && (
          <>
            <p className="rp-lead">喜歡 HOOPERALLY. 的服務嗎？</p>
            <div className="rp-thumbs">
              <button type="button" className="rp-thumb" onClick={() => answer(true)}>
                <span className="glass-circle"><IconThumbUp /></span>是
              </button>
              <button type="button" className="rp-thumb" onClick={() => answer(false)}>
                <span className="glass-circle"><IconThumbDown /></span>否
              </button>
            </div>
          </>
        )}
        {step === 'thanks' && (
          <>
            <p className="rp-lead">感謝你的支持！</p>
            <p className="rp-sub">我們會持續改善，帶來更好的球局體驗。</p>
          </>
        )}
        {step === 'store' && (
          <>
            <p className="rp-lead">感謝你的支持！</p>
            <p className="rp-sub">願意到 App Store 留下評價，讓更多球友認識 HOOPERALLY. 嗎？</p>
            <div className="rp-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>稍後再說</button>
              <a
                className="btn btn-primary"
                href={`https://apps.apple.com/app/id${APP_STORE_ID}?action=write-review`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setTimeout(onClose, 300)}
              >
                前往評價
              </a>
            </div>
          </>
        )}
      </div>
    </PromptCard>
  )
}
