import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMe, useStore, useUser } from '../lib/store'
import { statsOf, userOf } from '../lib/selectors'
import { formatTime, gameChip, threadKeyOf, timeAgo } from '../lib/utils'
import { markThreadSeen, seenAt, useSeen } from '../lib/unread'
import type { DB, Game, Message, RepliedMessage, SharedCard, User } from '../types'
import { Avatar, PageHead, useUI } from '../components/ui'
import { Countdown, GameTicket } from '../components/GameTicket'
import { IconBack, IconClose, IconMore, IconSearch, IconSend } from '../components/Icons'
import { ReportUserSheet } from '../components/ReportUser'
import { ShareSheet } from '../components/ShareGame'
import { haptic } from '../lib/haptics'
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
  const { db, sendMessage, forwardMessage, unsendMessage, hideMessage, pollFast, blockUser, unblockUser } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const { toast, confirm } = useUI()
  const [text, setText] = useState('')
  // 更多 (檢舉 / 封鎖), and what is being reported: the player, or one of their messages (long press)
  const [moreOpen, setMoreOpen] = useState(false)
  const [reporting, setReporting] = useState<{ message?: { id: string; preview: string } } | null>(null)
  // long press on a message: its menu (回覆、轉傳、拷貝…), the message lifted above the dimmed chat
  const [menu, setMenu] = useState<{ m: Message; el: HTMLElement } | null>(null)
  // 回覆: the message the next one answers, shown above the input
  const [replying, setReplying] = useState<Message | null>(null)
  // 轉傳: the message being sent on
  const [forwarding, setForwarding] = useState<Message | null>(null)
  // 收回 / 為自己刪除: gone from the conversation at once, back if the server refuses
  const [gone, setGone] = useState<Set<string>>(new Set())
  const press = useLongPress()
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // someone you have not talked to yet is fetched (a chat opened from their profile or a link)
  const { user: other, loading: loadingOther } = useUser(userId)
  // replies show up within a few seconds while a conversation is open
  useEffect(() => pollFast(), [pollFast])
  const aboutGame = db.games.find((g) => g.id === params.get('game'))
  const key = other ? threadKeyOf(me.id, other.id) : ''
  const messages = db.messages.filter((m) => m.threadKey === key && !gone.has(m.id))

  // Messages already here when the conversation opened appear as they are; only new ones slide in.
  const [initialIds] = useState(() => new Set(messages.map((m) => m.id)))
  // What I just sent, shown (and animated) at once instead of after the server answers.
  const [pending, setPending] = useState<{ id: number; text: string; replyTo?: RepliedMessage }[]>([])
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
      // the app shrinks its web view for the keyboard (lib/keyboard), so only .kb-open tells
      const kb = window.innerHeight - vv.height > 120 || document.documentElement.classList.contains('kb-open')
      if (window.scrollY || vv.offsetTop) window.scrollTo(0, 0)
      const log = logRef.current
      if (kb && log) {
        log.scrollTop = log.scrollHeight
        // in the app the conversation shrinks over the keyboard's rise (index.css): keep the end in view after it
        setTimeout(() => { log.scrollTop = log.scrollHeight }, 360)
      }
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    // the app (lib/keyboard): the keyboard's height changes the conversation's, with no viewport event
    window.addEventListener('kbchange', update)
    return () => {
      window.removeEventListener('kbchange', update)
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

  /** What a message says in one line: the report sheet's quote, and 回覆's. */
  const previewOf = (m: Pick<Message, 'kind' | 'text' | 'gameId'> & { cardName?: string }) =>
    m.kind === 'game' ? `［球局邀請］${db.games.find((g) => g.id === m.gameId)?.title ?? '球局'}`
    : m.kind === 'card' ? `［球員卡］${m.cardName || '球員卡'}`
    : m.text
  const quoteOf = (m: Message): RepliedMessage => ({ id: m.id, fromId: m.fromId, kind: m.kind, text: m.text, gameId: m.gameId, cardName: m.card?.name })
  /** Long press (or right click) on a message: its menu. */
  const pressable = (m: Message) => press((el) => setMenu({ m, el }))

  const startReply = (m: Message) => {
    setReplying(m)
    inputRef.current?.focus()
  }
  const copy = async (m: Message) => {
    try {
      await navigator.clipboard.writeText(m.text)
      toast('已拷貝')
    } catch {
      toast('無法拷貝，請稍後再試')
    }
  }
  const drop = async (m: Message, how: 'unsend' | 'hide') => {
    if (how === 'unsend') {
      const sure = await confirm({ title: '收回這則訊息？', message: `${other.displayName} 也將看不到這則訊息。`, confirmText: '收回', danger: true })
      if (!sure) return
    }
    setGone((g) => new Set(g).add(m.id))
    if (replying?.id === m.id) setReplying(null)
    const r = how === 'unsend' ? await unsendMessage(m.id) : await hideMessage(m.id)
    if (!r.ok) {
      setGone((g) => {
        const n = new Set(g)
        n.delete(m.id)
        return n
      })
      toast(r.error)
    }
  }
  /** Tap a reply's quote: glide to the message it answers, and flash it. */
  const jumpTo = (id: string) => {
    const el = logRef.current?.querySelector<HTMLElement>(`[data-mid="${id}"] .cv-msg`)
    if (!el) return toast('原訊息已不在對話中')
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.classList.remove('flash')
    void el.offsetWidth
    el.classList.add('flash')
  }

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
    const answering = replying
    setText('')
    setReplying(null)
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
    setPending((ps) => [...ps, { id, text: t, replyTo: answering ? quoteOf(answering) : undefined }])
    const r = await sendMessage(other.id, { kind: 'text', text: t, ...(answering ? { replyToId: answering.id } : {}) })
    if (!r.ok) {
      setPending((ps) => ps.filter((p) => p.id !== id))
      setText(t) // give the text back so it can be resent
      if (answering) setReplying(answering)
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
              {/* long press (or right click): the message's menu. display: contents, so the layout is untouched */}
              <div className="cv-press" data-mid={m.id} {...pressable(m)}>
              {m.kind === 'game' ? (
                <GameMessage mine={mine} me={me} other={other} game={db.games.find((g) => g.id === m.gameId)} fresh={isFresh(m)} />
              ) : m.kind === 'card' ? (
                <CardMessage mine={mine} me={me} other={other} card={m.card} fresh={isFresh(m)} />
              ) : (
                <>
                  {startsRun && <RunHead user={mine ? me : other} mine={mine} fresh={isFresh(m)} />}
                  <div className={'cv-msg ' + (mine ? 'mine' : 'theirs') + (m.replyTo ? ' has-reply' : '') + (isFresh(m) ? ' fresh' : '')}>
                    {m.replyTo && (
                      <ReplyQuote mine={mine} me={me} other={other} quote={m.replyTo} text={previewOf(m.replyTo)} onJump={() => jumpTo(m.replyTo!.id)} />
                    )}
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
              <div className={'cv-msg mine fresh' + (p.replyTo ? ' has-reply' : '')}>
                {p.replyTo && <ReplyQuote mine me={me} other={other} quote={p.replyTo} text={previewOf(p.replyTo)} />}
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
      {menu && (
        <MessageMenu
          anchor={menu.el}
          mine={menu.m.fromId === me.id}
          at={menu.m.at}
          onClose={() => setMenu(null)}
          items={[
            !blocked && { label: '回覆', icon: <IconReply />, run: () => startReply(menu.m) },
            forwardable(menu.m, db) && { label: '轉傳', icon: <IconSend width={22} height={22} />, run: () => setForwarding(menu.m) },
            menu.m.kind === 'text' && { label: '拷貝', icon: <IconCopy />, run: () => copy(menu.m) },
            menu.m.fromId === me.id && { label: '收回', icon: <IconUnsend />, run: () => drop(menu.m, 'unsend') },
            { label: '為自己刪除', icon: <IconTrash />, run: () => drop(menu.m, 'hide') },
            menu.m.fromId !== me.id && {
              label: '檢舉', icon: <IconReport />, danger: true,
              run: () => setReporting({ message: { id: menu.m.id, preview: previewOf({ ...menu.m, cardName: menu.m.card?.name }) } }),
            },
          ]}
        />
      )}
      {forwarding && (
        <ShareSheet
          heading="轉傳"
          sendLabel="轉傳"
          sentText={(n) => `已轉傳給 ${n} 位球友`}
          emptyHint="搜尋球友的名字，把這則訊息轉傳給他們"
          onSend={(ids) => forwardMessage(forwarding.id, ids)}
          onClose={() => setForwarding(null)}
        />
      )}

      {blocked ? (
        <p className="cv-blocked">你已封鎖 {other.displayName}，無法傳送訊息。<Link to={`/user/${other.id}`}>到對方檔案解除封鎖</Link></p>
      ) : (
      <>
      {replying && (
        <div className="cv-replying">
          <div className="cv-replying-text">
            <b>{replying.fromId === me.id ? '回覆自己' : `回覆 ${other.displayName}`}</b>
            <span className="ellipsis">{previewOf({ ...replying, cardName: replying.card?.name })}</span>
          </div>
          <button type="button" className="cv-replying-x" onClick={() => setReplying(null)} aria-label="取消回覆"
            onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => e.preventDefault()}>
            <IconClose width={20} height={20} />
          </button>
        </div>
      )}
      <form className="cv-input glass-search" onSubmit={send}>
        <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder={aboutGame && !askedAlready ? '想問發起人什麼？' : '請輸入訊息'} aria-label="訊息" enterKeyHint="send" />
        <button className="cv-send glass-circle" type="submit" aria-label="送出" disabled={!text.trim()}
          // tapping send must not take focus from the input, or the phone keyboard closes
          onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => e.preventDefault()}>
          <IconSend width={22} height={22} />
        </button>
      </form>
      </>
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
 * Long press (~0.5 s, holding still) or right click: a chat message's menu. Returns the handlers for one element.
 * A scroll or a moved finger cancels it, so scrolling the conversation never opens it.
 */
function useLongPress() {
  const timer = useRef<number | null>(null)
  const sink = useRef<number | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  // the message being held: it sinks a little while the finger stays (.pressing), as in Instagram
  const held = useRef<HTMLElement | null>(null)
  const cancel = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    if (sink.current !== null) clearTimeout(sink.current)
    timer.current = null
    sink.current = null
    start.current = null
    held.current?.classList.remove('pressing')
    held.current = null
  }
  useEffect(() => cancel, [])
  return (onPress: (el: HTMLElement) => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      cancel()
      start.current = { x: e.clientX, y: e.clientY }
      const el = e.currentTarget
      const msg = el.querySelector<HTMLElement>('.cv-msg')
      held.current = msg
      // a short wait first, so a tap or the start of a scroll doesn't make it sink
      sink.current = window.setTimeout(() => {
        sink.current = null
        msg?.classList.add('pressing')
      }, 90)
      timer.current = window.setTimeout(() => {
        timer.current = null
        haptic()
        onPress(el)
        msg?.classList.remove('pressing')
        held.current = null
      }, 500)
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = start.current
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancel()
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
      e.preventDefault()
      const wasHeld = timer.current === null && start.current !== null
      cancel()
      if (!wasHeld) onPress(e.currentTarget)
    },
  })
}

/** 轉傳 needs something to send on: not a cancelled game, nor a deleted card. */
const forwardable = (m: Message, db: DB) =>
  m.kind === 'card' ? !!m.card : m.kind === 'game' ? db.games.some((g) => g.id === m.gameId) : true

/** "你回覆了 SHAI" + what they said, faded, above the reply; tap to go to it. */
function ReplyQuote({ mine, me, other, quote, text, onJump }: {
  mine: boolean; me: User; other: User; quote: RepliedMessage; text: string; onJump?: () => void
}) {
  const toSelf = quote.fromId === (mine ? me.id : other.id)
  const caption = mine ? (toSelf ? '你回覆了自己' : `你回覆了 ${other.displayName}`) : toSelf ? `${other.displayName} 回覆了自己` : `${other.displayName} 回覆了你`
  return (
    <button type="button" className="cv-quote" onClick={onJump} disabled={!onJump} aria-label={`${caption}：${text}`}>
      <span className="cv-quote-cap">{caption}</span>
      <span className="cv-quote-text">{text}</span>
    </button>
  )
}

type MenuItem = { label: string; icon: ReactNode; danger?: boolean; run: () => void }

/**
 * A message's long-press menu, as in Instagram: the chat dims and blurs, the message stays lifted
 * where it was (a copy of it, on top), and the menu opens under it (above, near the bottom of the screen).
 */
function MessageMenu({ anchor, mine, at, items, onClose }: {
  anchor: HTMLElement; mine: boolean; at: number; items: (MenuItem | false)[]; onClose: () => void
}) {
  const target = anchor.querySelector<HTMLElement>('.cv-msg') ?? anchor
  const [rect] = useState(() => target.getBoundingClientRect())
  const liftRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; shift: number } | null>(null)
  // lifting the finger that long-pressed lands a click on the backdrop: not a tap to close
  const [openedAt] = useState(() => Date.now())
  const tapOut = () => Date.now() - openedAt > 400 && onClose()

  useLayoutEffect(() => {
    // the lifted copy: the message's own markup, without its slide-in
    const copy = target.cloneNode(true) as HTMLElement
    copy.classList.remove('fresh', 'flash', 'pressing', 'lifted')
    copy.removeAttribute('title')
    liftRef.current?.replaceChildren(copy)
    // the copy takes the message's place: the one in the chat stays hidden until the menu closes
    target.classList.add('lifted')
    // menu under the message if it fits, else above; a message taller than the screen is moved up to make room
    const h = menuRef.current?.offsetHeight ?? 0
    const vh = window.visualViewport?.height ?? window.innerHeight
    const gap = 10
    const topSafe = 60
    const bottomSafe = vh - 24
    if (rect.bottom + gap + h <= bottomSafe) setPos({ top: rect.bottom + gap, shift: 0 })
    else if (rect.top - gap - h >= topSafe) setPos({ top: rect.top - gap - h, shift: 0 })
    else {
      // lift the message so its bottom and the menu fit above the bottom of the screen
      const shift = Math.min(0, bottomSafe - h - gap - rect.bottom)
      setPos({ top: rect.bottom + shift + gap, shift })
    }
  }, [target, rect])
  useEffect(() => () => target.classList.remove('lifted'), [target])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const d = new Date(at)
  const when = `${d.getMonth() + 1}月${d.getDate()}日 ${formatTime(at)}`
  const side = mine ? { right: window.innerWidth - rect.right } : { left: rect.left }
  const pick = (it: MenuItem) => {
    onClose()
    it.run()
  }

  return createPortal(
    <div className="mm-backdrop" onClick={tapOut} onContextMenu={(e) => e.preventDefault()}>
      <div
        ref={liftRef}
        className="mm-lift"
        aria-hidden
        style={{ top: rect.top, left: rect.left, width: rect.width, transform: `translateY(${pos?.shift ?? 0}px)` }}
      />
      <div
        ref={menuRef}
        className={'mm-menu' + (mine ? ' mine' : '')}
        role="menu"
        aria-label={`訊息選項，${when}`}
        style={{ top: pos?.top ?? rect.bottom, ...side, visibility: pos ? 'visible' : 'hidden' }}
        onClick={(e) => e.stopPropagation()}
      >
        <time className="mm-when" dateTime={d.toISOString()}>{when}</time>
        {items.filter((it): it is MenuItem => !!it).map((it) => (
          <button key={it.label} type="button" role="menuitem" className={'mm-item' + (it.danger ? ' danger' : '')} onClick={() => pick(it)}>
            {it.icon}
            <span>{it.label}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body,
  )
}

const menuIcon = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
const IconReply = () => <svg {...menuIcon}><path d="M9 6 4 11l5 5" /><path d="M4 11h10a6 6 0 0 1 6 6v2" /></svg>
const IconCopy = () => <svg {...menuIcon}><rect x="8" y="8" width="12" height="13" rx="2.5" /><path d="M16 8V5.5A2.5 2.5 0 0 0 13.5 3h-7A2.5 2.5 0 0 0 4 5.5v9A2.5 2.5 0 0 0 6.5 17H8" /></svg>
const IconUnsend = () => <svg {...menuIcon}><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>
const IconTrash = () => <svg {...menuIcon}><path d="M4 6.5h16M9.5 6.5V4.5h5v2M6 6.5l1 13.5h10l1-13.5" /></svg>
const IconReport = () => <svg {...menuIcon}><path d="M5 4h14a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 19 17h-6l-4 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-10A1.5 1.5 0 0 1 5 4z" /><path d="M12 7.5v4.5M12 14.5v.01" /></svg>
