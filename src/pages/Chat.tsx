import { Fragment, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMe, useStore, useUser } from '../lib/store'
import { statsOf, userOf } from '../lib/selectors'
import { formatTime, gameChip, threadKeyOf, timeAgo } from '../lib/utils'
import { markThreadSeen, seenAt, useSeen } from '../lib/unread'
import type { DB, Game, Message, SharedCard, User } from '../types'
import { Avatar, PageHead, useUI } from '../components/ui'
import { Countdown, GameTicket } from '../components/GameTicket'
import { IconBack, IconMore, IconSearch, IconSend } from '../components/Icons'
import { ReportUserSheet } from '../components/ReportUser'
import { ChatSkeleton } from '../components/Loader'
import { CardViewer } from '../components/KeptCards'

/**
 * 聊天室 (CHAT. ROOM.): the list of conversations, and one conversation.
 * Phones show one or the other; wide screens show the list beside the open conversation.
 */

export function ChatList() {
  return (
    <div className="chat-shell">
      <ThreadPane />
      <section className="chat-main chat-main-empty">
        <p>選擇一位球友開始聊天</p>
      </section>
    </div>
  )
}

export function Chat() {
  const { userId } = useParams()
  return (
    <div className="chat-shell has-thread">
      <ThreadPane activeId={userId} />
      {/* remount per person, so the unread line is worked out afresh for each conversation */}
      <Conversation key={userId} userId={userId ?? ''} />
    </div>
  )
}

/* ---------- the list ---------- */

interface Thread {
  key: string
  other: User
  last: Message
  /** newest message from the other person */
  lastIn: number
}

function useThreads(): Thread[] {
  const { db } = useStore()
  const me = useMe()
  const map = new Map<string, Thread>()
  for (const m of db.messages) {
    const [a, b] = m.threadKey.split('|')
    if (a !== me.id && b !== me.id) continue
    const other = userOf(db, a === me.id ? b : a)
    if (!other) continue
    const t = map.get(m.threadKey) ?? { key: m.threadKey, other, last: m, lastIn: 0 }
    if (m.at >= t.last.at) t.last = m
    if (m.fromId !== me.id) t.lastIn = Math.max(t.lastIn, m.at)
    map.set(m.threadKey, t)
  }
  return [...map.values()].sort((x, y) => y.last.at - x.last.at)
}

/** "SHAI 邀請你加入球局" and the like, for a game card in a conversation. */
function gameCaption(game: Game | undefined, mine: boolean, me: User, other: User): string {
  if (!game) return '（球局已取消）'
  if (mine) return game.hostId === me.id ? `你邀請 ${other.displayName} 加入球局` : '你詢問了這場球局'
  return game.hostId === other.id ? `${other.displayName} 邀請你加入球局` : `${other.displayName} 分享了一場球局`
}

/** "SHAI 分享了一張球員卡" */
const cardCaption = (mine: boolean, other: User) => (mine ? '你分享了一張球員卡' : `${other.displayName} 分享了一張球員卡`)

/** One line for a message: the chat list's preview, and the in-app message banner. */
export function preview(db: DB, me: User, other: User, m: Message): string {
  if (m.kind === 'game') return gameCaption(db.games.find((g) => g.id === m.gameId), m.fromId === me.id, me, other)
  if (m.kind === 'card') return cardCaption(m.fromId === me.id, other)
  return (m.fromId === me.id ? '你：' : '') + m.text
}

function ThreadPane({ activeId }: { activeId?: string }) {
  const { db } = useStore()
  const me = useMe()
  const seen = useSeen(db, me.id)
  const threads = useThreads()
  const [q, setQ] = useState('')
  const query = q.trim().toLowerCase()
  const shown = query
    ? threads.filter((t) => t.other.displayName.toLowerCase().includes(query) || (t.last.kind === 'text' && t.last.text.toLowerCase().includes(query)))
    : threads

  return (
    <aside className="page chat-side">
      <PageHead lines={['CHAT.', 'ROOM.']} label="聊天室" />
      <label className="glass-search">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="查詢" aria-label="查詢對話" type="search" />
        <IconSearch width={26} height={26} strokeWidth={2.2} />
      </label>

      {shown.length === 0 ? (
        <p className="chat-empty">
          {query ? '找不到符合的對話。' : <>還沒有對話。<br />在球局頁按「詢問細節」，或到好友頁私訊球友。</>}
        </p>
      ) : (
        <div className="thread-cards">
          {shown.map((t) => {
            const unread = seen !== null && t.lastIn > (seen[t.key] ?? 0)
            return (
              <Link
                key={t.key}
                to={`/chat/${t.other.id}`}
                className={'thread-card' + (unread ? ' unread' : '') + (t.other.id === activeId ? ' active' : '')}
                aria-label={`${t.other.displayName}${unread ? '，有未讀訊息' : ''}`}
              >
                <Avatar user={t.other} size={56} />
                <div className="thread-text">
                  <b>
                    <span className="ellipsis">{t.other.displayName}</span>
                    {unread && <i className="unread-dot" aria-hidden />}
                  </b>
                  <span className="ellipsis">{preview(db, me, t.other, t.last)}</span>
                </div>
                <time dateTime={new Date(t.last.at).toISOString()}>{timeAgo(t.last.at)}</time>
              </Link>
            )
          })}
        </div>
      )}
    </aside>
  )
}

/* ---------- one conversation ---------- */

function Conversation({ userId }: { userId: string }) {
  const [params] = useSearchParams()
  const { db, sendMessage, pollFast, blockUser, unblockUser } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const { toast, confirm } = useUI()
  const [text, setText] = useState('')
  // 更多 (檢舉 / 封鎖), and what is being reported: the player, or one of their messages (long press)
  const [moreOpen, setMoreOpen] = useState(false)
  const [reporting, setReporting] = useState<{ message?: { id: string; preview: string } } | null>(null)
  const press = useLongPress()
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // someone you have not talked to yet is fetched (a chat opened from their profile or a link)
  const { user: other, loading: loadingOther } = useUser(userId)
  // replies show up within a few seconds while a conversation is open
  useEffect(() => pollFast(), [pollFast])
  const aboutGame = db.games.find((g) => g.id === params.get('game'))
  const key = other ? threadKeyOf(me.id, other.id) : ''
  const messages = db.messages.filter((m) => m.threadKey === key)

  // Messages already here when the conversation opened appear as they are; only new ones slide in.
  const [initialIds] = useState(() => new Set(messages.map((m) => m.id)))
  // What I just sent, shown (and animated) at once instead of after the server answers.
  const [pending, setPending] = useState<{ id: number; text: string }[]>([])
  const pendingSeq = useRef(0)
  // pending id -> the real message that replaced it; that one takes over silently, without animating again
  const claims = useRef(new Map<number, string>())
  const claimedIds = new Set(claims.current.values())
  for (const p of pending) {
    if (claims.current.has(p.id)) continue
    const real = messages.find((m) => m.fromId === me.id && m.kind === 'text' && m.text === p.text && !initialIds.has(m.id) && !claimedIds.has(m.id))
    if (real) {
      claims.current.set(p.id, real.id)
      claimedIds.add(real.id)
    }
  }
  const shownPending = pending.filter((p) => !claims.current.has(p.id))
  const isFresh = (m: Message) => !initialIds.has(m.id) && !claimedIds.has(m.id)

  // where the unread messages started when this conversation was opened (null: no tracking yet)
  const [since] = useState(() => (key ? seenAt(db, me.id, key) : null))
  const firstUnread = since === null ? -1 : messages.findIndex((m) => m.fromId !== me.id && m.at > since)

  const scrolled = useRef(false)
  useEffect(() => {
    // jump to the end on opening; glide there when a message comes in
    // scroll the log itself: scrollIntoView would also scroll the page, which iOS has already moved for the keyboard
    const log = logRef.current
    log?.scrollTo({ top: log.scrollHeight, behavior: scrolled.current ? 'smooth' : 'auto' })
    scrolled.current = true
  }, [messages.length, shownPending.length])

  // Phone keyboard (lib/keyboard keeps --vvh and .kb-open): the conversation is sized to what is
  // visible; keep the page unpanned, so the input sits right above the keyboard, and the newest message in view.
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => {
      const kb = window.innerHeight - vv.height > 120
      if (window.scrollY || vv.offsetTop) window.scrollTo(0, 0)
      const log = logRef.current
      if (kb && log) log.scrollTop = log.scrollHeight
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])

  const lastAt = messages.length ? messages[messages.length - 1].at : 0
  useEffect(() => {
    if (key && lastAt) markThreadSeen(me.id, key, lastAt)
  }, [me.id, key, lastAt])

  if (!other) {
    if (loadingOther) return <section className="chat-main"><ChatSkeleton /></section>
    return (
      <section className="chat-main chat-main-empty">
        <p>找不到這位球友。</p>
      </section>
    )
  }

  const stats = statsOf(db, other.id)
  const blocked = (db.blocked ?? []).some((b) => b.id === other.id)

  /** What a reported message says, as the report sheet quotes it. */
  const previewOf = (m: Message) =>
    m.kind === 'game' ? `［球局邀請］${db.games.find((g) => g.id === m.gameId)?.title ?? '球局'}`
    : m.kind === 'card' ? `［球員卡］${m.card?.name || '球員卡'}`
    : m.text
  /** Long press (or right click) on one of their messages: 檢舉 it. */
  const reportable = (m: Message) => press(() => setReporting({ message: { id: m.id, preview: previewOf(m) } }))

  const onBlock = async () => {
    setMoreOpen(false)
    if (blocked) {
      const r = await unblockUser(other.id)
      return toast(r.ok ? `已解除封鎖 ${other.displayName}` : r.error)
    }
    const sure = await confirm({
      title: `封鎖 ${other.displayName}？`,
      message: '對方將無法傳訊息給你、加你好友或加入你開的球局，你們也會互相看不到檔案與聊天紀錄。好友關係會一併解除。對方不會收到通知。',
      confirmText: '封鎖',
      danger: true,
    })
    if (!sure) return
    const r = await blockUser(other.id)
    toast(r.ok ? `已封鎖 ${other.displayName}` : r.error)
  }
  const askedAlready = !!aboutGame && messages.some((m) => m.kind === 'game' && m.gameId === aboutGame.id)

  const send = async (e: FormEvent) => {
    e.preventDefault()
    const t = text.trim()
    if (!t) return
    setText('')
    // keep the keyboard up so the next message can be typed straight away
    inputRef.current?.focus()
    // First question about a game: attach the game card so the host knows which one.
    if (aboutGame && !askedAlready) {
      const r = await sendMessage(other.id, { kind: 'game', text: '', gameId: aboutGame.id })
      if (!r.ok) {
        setText(t)
        return toast(r.error)
      }
    }
    const id = ++pendingSeq.current
    setPending((ps) => [...ps, { id, text: t }])
    const r = await sendMessage(other.id, { kind: 'text', text: t })
    if (!r.ok) {
      setPending((ps) => ps.filter((p) => p.id !== id))
      setText(t) // give the text back so it can be resent
      toast(r.error)
    }
  }

  return (
    <section className="chat-main">
      <header className="cv-head">
        <button className="cv-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/chats'))} aria-label="返回">
          <IconBack width={28} height={28} />
        </button>
        <Link to={`/user/${other.id}`} className="cv-who">
          <span className="cv-name">
            <Avatar user={other} size={52} />
            <b className="ellipsis">{other.displayName}</b>
          </span>
          <span className="cv-stats">
            累積 {stats.games} 場球局，{stats.wins} W {stats.losses} L
          </span>
        </Link>
        <button type="button" className="cv-back cv-more" onClick={() => setMoreOpen(true)} aria-label="更多" aria-haspopup="dialog">
          <IconMore width={22} height={22} />
        </button>
      </header>

      <div className="cv-log" ref={logRef} aria-live="polite">
        {aboutGame && !askedAlready && (
          <div className="cv-about">
            <span>你正在詢問這場球局</span>
            <GameTicket game={aboutGame} chip={gameChip(aboutGame)} side={<Countdown game={aboutGame} />} className="ticket-chat" />
          </div>
        )}
        {messages.length === 0 && !aboutGame && <p className="chat-empty">和 {other.displayName} 打聲招呼吧！</p>}
        {messages.map((m, i) => {
          const mine = m.fromId === me.id
          const unreadLine = i === firstUnread
          const prev = messages[i - 1]
          // a run of messages from one person gets their picture once, at the top
          const startsRun = !prev || prev.fromId !== m.fromId || unreadLine
          // their messages after the unread line are light, like mine (as in the design)
          const light = mine || (firstUnread !== -1 && i >= firstUnread)
          return (
            <Fragment key={m.id}>
              {unreadLine && (
                <div className="cv-unread" role="separator">
                  <span>以下是未讀取的訊息</span>
                </div>
              )}
              {/* their messages: long press (or right click) to 檢舉. display: contents, so the layout is untouched */}
              <div className="cv-press" {...(mine ? {} : reportable(m))}>
              {m.kind === 'game' ? (
                <GameMessage mine={mine} me={me} other={other} game={db.games.find((g) => g.id === m.gameId)} fresh={isFresh(m)} />
              ) : m.kind === 'card' ? (
                <CardMessage mine={mine} me={me} other={other} card={m.card} fresh={isFresh(m)} />
              ) : (
                <>
                  {startsRun && <RunHead user={mine ? me : other} mine={mine} fresh={isFresh(m)} />}
                  <div className={'cv-msg ' + (mine ? 'mine' : 'theirs') + (isFresh(m) ? ' fresh' : '')}>
                    <span className={'cv-bubble' + (light ? ' light' : '')} title={formatTime(m.at)}>{m.text}</span>
                  </div>
                </>
              )}
              </div>
            </Fragment>
          )
        })}
        {shownPending.map((p, i) => {
          const last = messages[messages.length - 1]
          const startsRun = i === 0 && (!last || last.fromId !== me.id || firstUnread === messages.length - 1)
          return (
            <Fragment key={'p' + p.id}>
              {startsRun && <RunHead user={me} mine fresh />}
              <div className="cv-msg mine fresh">
                <span className="cv-bubble light">{p.text}</span>
              </div>
            </Fragment>
          )
        })}
      </div>

      {moreOpen && (
        <div className="sheet-backdrop" onClick={() => setMoreOpen(false)}>
          <div className="sheet glass-sheet" role="dialog" aria-modal="true" aria-label={`${other.displayName} 的選項`} onClick={(e) => e.stopPropagation()}>
            <div className="stack-8">
              <button className="sheet-option" onClick={() => { setMoreOpen(false); setReporting({}) }}>
                <b className="pl-danger">檢舉 {other.displayName}</b>
                <span className="muted small">要檢舉某則訊息，長按那則訊息</span>
              </button>
              <button className="sheet-option" onClick={onBlock}>
                <b className={blocked ? '' : 'pl-danger'}>{blocked ? '解除封鎖' : `封鎖 ${other.displayName}`}</b>
              </button>
            </div>
          </div>
        </div>
      )}
      {reporting && <ReportUserSheet user={other} message={reporting.message} onClose={() => setReporting(null)} />}

      {blocked ? (
        <p className="cv-blocked">你已封鎖 {other.displayName}，無法傳送訊息。<Link to={`/user/${other.id}`}>到對方檔案解除封鎖</Link></p>
      ) : (
      <form className="cv-input glass-search" onSubmit={send}>
        <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder={aboutGame && !askedAlready ? '想問發起人什麼？' : '請輸入訊息'} aria-label="訊息" enterKeyHint="send" />
        <button className="cv-send glass-circle" type="submit" aria-label="送出" disabled={!text.trim()}
          // tapping send must not take focus from the input, or the phone keyboard closes
          onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => e.preventDefault()}>
          <IconSend width={22} height={22} />
        </button>
      </form>
      )}
    </section>
  )
}

function RunHead({ user, mine, fresh, children }: { user: User; mine: boolean; fresh?: boolean; children?: ReactNode }) {
  return (
    <div className={'cv-run ' + (mine ? 'mine' : 'theirs') + (fresh ? ' fresh' : '')}>
      <Avatar user={user} size={36} />
      {children}
    </div>
  )
}

/**
 * "SHAI 分享了一張球員卡" + the card's front, small (the picture comes from Blob storage, so a card
 * shared many times is still one picture). Tap: the card opened, to flip. Gone once it's deleted.
 */
function CardMessage({ mine, me, other, card, fresh }: { mine: boolean; me: User; other: User; card: SharedCard | undefined; fresh?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <RunHead user={mine ? me : other} mine={mine} fresh={fresh}>
        <b className="cv-caption">{cardCaption(mine, other)}</b>
      </RunHead>
      <div className={'cv-msg cv-card ' + (mine ? 'mine' : 'theirs') + (fresh ? ' fresh' : '')}>
        {card ? (
          <button type="button" className="cv-card-pic" onClick={() => setOpen(true)} aria-label={`打開 ${card.name || '這張'} 球員卡`}>
            <img src={card.front} alt="" loading="lazy" decoding="async" />
          </button>
        ) : (
          <span className="cv-bubble cv-card-gone">這張球員卡已刪除</span>
        )}
      </div>
      {/* on the page itself: the conversation's glass and animations would hold a fixed sheet inside them */}
      {open && card && createPortal(<CardViewer card={card} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

/** "SHAI 邀請你加入球局" + the game's ticket. */
function GameMessage({ mine, me, other, game, fresh }: { mine: boolean; me: User; other: User; game: Game | undefined; fresh?: boolean }) {
  return (
    <>
      <RunHead user={mine ? me : other} mine={mine} fresh={fresh}>
        <b className="cv-caption">{gameCaption(game, mine, me, other)}</b>
      </RunHead>
      {game && (
        <div className={'cv-msg cv-game ' + (mine ? 'mine' : 'theirs') + (fresh ? ' fresh' : '')}>
          <GameTicket game={game} chip={gameChip(game)} side={<Countdown game={game} />} className="ticket-chat" />
        </div>
      )}
    </>
  )
}

/**
 * Long press (~0.5 s, holding still) or right click: for 檢舉 on a chat message. Returns the handlers for one element.
 * A scroll or a moved finger cancels it, so scrolling the conversation never opens it.
 */
function useLongPress() {
  const timer = useRef<number | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const cancel = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    start.current = null
  }
  useEffect(() => cancel, [])
  return (onPress: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      cancel()
      start.current = { x: e.clientX, y: e.clientY }
      timer.current = window.setTimeout(() => {
        timer.current = null
        navigator.vibrate?.(10)
        onPress()
      }, 500)
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = start.current
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancel()
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault()
      cancel()
      onPress()
    },
  })
}
