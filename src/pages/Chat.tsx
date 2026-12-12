import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { userOf } from '../lib/selectors'
import { formatTime, threadKeyOf } from '../lib/utils'
import { markThreadSeen } from '../lib/unread'
import { Avatar, Empty, GameRow, TopBar, useUI } from '../components/ui'
import { IconSend } from '../components/Icons'

export function Chat() {
  const { userId } = useParams()
  const [params] = useSearchParams()
  const { db, sendMessage } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const [text, setText] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const other = userId ? userOf(db, userId) : undefined
  const aboutGame = db.games.find((g) => g.id === params.get('game'))
  const key = other ? threadKeyOf(me.id, other.id) : ''
  const messages = db.messages.filter((m) => m.threadKey === key)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length])

  const lastAt = messages.length ? messages[messages.length - 1].at : 0
  useEffect(() => {
    if (key && lastAt) markThreadSeen(me.id, key, lastAt)
  }, [me.id, key, lastAt])

  if (!other) return <div className="screen"><TopBar /><Empty>找不到這位球友。</Empty></div>

  const send = async (e: FormEvent) => {
    e.preventDefault()
    const t = text.trim()
    if (!t) return
    setText('')
    // First question about a game: attach the game card so the host knows which one.
    if (aboutGame && !messages.some((m) => m.kind === 'game' && m.gameId === aboutGame.id)) {
      const r = await sendMessage(other.id, { kind: 'game', text: '', gameId: aboutGame.id })
      if (!r.ok) {
        setText(t)
        return toast(r.error)
      }
    }
    const r = await sendMessage(other.id, { kind: 'text', text: t })
    if (!r.ok) {
      setText(t) // give the text back so it can be resent
      toast(r.error)
    }
  }

  return (
    <div className="screen chat-screen">
      <div className="chat-split">
      <aside className="chat-threads">
        <h2 className="section-title">訊息</h2>
        <ThreadList activeId={other.id} />
      </aside>
      <section className="chat-pane">
      <TopBar
        title={
          <Link to={`/user/${other.id}`} className="chat-title">
            <Avatar user={other} size={30} />
            <span>{other.displayName}</span>
          </Link>
        }
      />
      {aboutGame && (
        <div className="chat-context">
          <div className="muted small">詢問球局</div>
          <GameRow game={aboutGame} />
        </div>
      )}
      <div className="chat-log" aria-live="polite">
        {messages.length === 0 && <Empty>和 {other.displayName} 打聲招呼吧！</Empty>}
        {messages.map((m) => {
          const mine = m.fromId === me.id
          const game = m.gameId ? db.games.find((g) => g.id === m.gameId) : undefined
          return (
            <div key={m.id} className={'msg ' + (mine ? 'mine' : 'theirs')}>
              {m.kind === 'game' ? (
                game ? (
                  <div className="msg-game">
                    <div className="small muted">{mine
                        ? game.hostId === me.id ? `你邀請 ${other.displayName} 加入球局` : '你詢問了這場球局'
                        : game.hostId === other.id ? `${other.displayName} 邀請你加入球局` : `${other.displayName} 分享了一場球局`}</div>
                    <GameRow game={game} />
                  </div>
                ) : (
                  <div className="bubble muted">（球局已取消）</div>
                )
              ) : (
                <div className="bubble">{m.text}</div>
              )}
              <time className="msg-time">{formatTime(m.at)}</time>
            </div>
          )
        })}
        <div ref={endRef} />
      </div>
      <form className="chat-input" onSubmit={send}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={aboutGame ? '想問發起人什麼？' : '輸入訊息'} aria-label="訊息" />
        <button className="send-btn" type="submit" aria-label="送出" disabled={!text.trim()}>
          <IconSend width={18} height={18} />
        </button>
      </form>
      </section>
      </div>
    </div>
  )
}

function ThreadList({ activeId }: { activeId?: string }) {
  const { db } = useStore()
  const me = useMe()
  const threads = new Map<string, { otherId: string; last: (typeof db.messages)[number] }>()
  for (const m of db.messages) {
    const [a, b] = m.threadKey.split('|')
    if (a !== me.id && b !== me.id) continue
    threads.set(m.threadKey, { otherId: a === me.id ? b : a, last: m })
  }
  const list = [...threads.values()].sort((x, y) => y.last.at - x.last.at)

  if (list.length === 0) return <Empty>還沒有對話。在球局頁按「詢問細節」，或到好友頁私訊球友。</Empty>
  return (
    <div className="thread-list">
      {list.map(({ otherId, last }) => {
        const u = userOf(db, otherId)
        if (!u) return null
        return (
          <Link key={otherId} to={`/chat/${otherId}`} className={'person-row' + (otherId === activeId ? ' active' : '')}>
            <div className="person-main">
              <Avatar user={u} size={44} />
              <div className="grow ellipsis">
                <b>{u.displayName}</b>
                <div className="muted small ellipsis">{last.kind === 'game' ? '[球局]' : (last.fromId === me.id ? '你：' : '') + last.text}</div>
              </div>
            </div>
            <time className="muted small">{formatTime(last.at)}</time>
          </Link>
        )
      })}
    </div>
  )
}

export function ChatList() {
  return (
    <div className="screen chat-screen">
      <div className="chat-split">
        <aside className="chat-threads chat-threads-only">
          <TopBar title="訊息" />
          <ThreadList />
        </aside>
        <section className="chat-pane chat-pane-empty">
          <Empty>選擇左側的對話開始聊天</Empty>
        </section>
      </div>
    </div>
  )
}
