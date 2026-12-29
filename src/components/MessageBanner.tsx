import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { userOf } from '../lib/selectors'
import { preview } from '../pages/Chat'
import type { Message } from '../types'
import { Avatar } from './ui'

const SHOW_MS = 4500
/** Messages older than this when they show up are not banner news (the app polls every 15 s while open). */
const FRESH_MS = 60_000

/**
 * A banner across the top when someone messages you while the app is open (like Instagram's):
 * tap it to open the chat, swipe it up to dismiss. Not shown inside that same chat.
 */
export function MessageBanner() {
  const { db, me, pushOn } = useStore()
  const nav = useNavigate()
  const known = useRef<Set<string> | null>(null)
  /** The account `known` is about. */
  const knownFor = useRef<string | null>(null)
  const [msg, setMsg] = useState<Message | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [dragY, setDragY] = useState(0)
  const drag = useRef<{ y: number; moved: boolean } | null>(null)
  const timer = useRef<number | undefined>(undefined)

  // find messages that arrived since the last update
  useEffect(() => {
    if (!me) return
    const ids = db.messages.map((m) => m.id)
    // First load, or another account now (多帳號 switch, sign-in): what is there already is not news.
    if (!known.current || knownFor.current !== me.id) {
      known.current = new Set(ids)
      knownFor.current = me.id
      setMsg(null)
      return
    }
    const now = Date.now()
    const fresh = db.messages.filter(
      (m) =>
        !known.current!.has(m.id) &&
        m.fromId !== me.id &&
        m.threadKey.split('|').includes(me.id) &&
        // Only just sent: older ones came while the app was in the background (already pushed) or were read elsewhere.
        now - m.at < FRESH_MS,
    )
    for (const id of ids) known.current.add(id)
    const open = decodeURIComponent(location.hash.match(/^#\/chat\/([^?/]+)/)?.[1] ?? '')
    // 邀請加入球局 is pushed even while the app is open (api/action.ts): with notifications on here, that
    // push is the banner, so don't show a second one.
    // 靜音: no banner either
    const muted = new Set((db.threadSettings ?? []).filter((t) => t.muted).map((t) => t.otherId))
    const newest = fresh.filter((m) => m.fromId !== open && !muted.has(m.fromId) && !(pushOn && m.kind === 'game')).sort((a, b) => b.at - a.at)[0]
    if (newest) {
      setMsg(newest)
      setLeaving(false)
      setDragY(0)
    }
  }, [db.messages, db.threadSettings, me, pushOn])

  const dismiss = () => {
    clearTimeout(timer.current)
    setLeaving(true)
  }
  const arm = () => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(dismiss, SHOW_MS)
  }
  useEffect(() => {
    if (msg) arm()
    return () => clearTimeout(timer.current)
  }, [msg])

  if (!msg || !me) return null
  const from = userOf(db, msg.fromId)
  if (!from) return null

  const onDown = (e: PointerEvent) => {
    clearTimeout(timer.current) // hold to keep it up
    drag.current = { y: e.clientY, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e: PointerEvent) => {
    if (!drag.current) return
    const dy = e.clientY - drag.current.y
    if (Math.abs(dy) > 6) drag.current.moved = true
    setDragY(dy < 0 ? dy : dy / 4) // up follows the finger, down only gives a little
  }
  const onUp = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (dragY < -30) return dismiss()
    setDragY(0)
    if (!d.moved) {
      dismiss()
      nav(`/chat/${from.id}`)
      return
    }
    arm()
  }

  return (
    <div
      key={msg.id}
      className={'msg-banner' + (leaving ? ' leaving' : '') + (drag.current ? ' dragging' : '')}
      style={dragY ? { transform: `translateY(${dragY}px)` } : undefined}
      role="button"
      tabIndex={0}
      aria-label={`${from.displayName} 傳來訊息：${preview(db, me, from, msg)}，點一下開啟聊天室`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          dismiss()
          nav(`/chat/${from.id}`)
        }
      }}
      onAnimationEnd={() => leaving && setMsg(null)}
    >
      <Avatar user={from} size={46} />
      <div className="msg-banner-text">
        <b className="ellipsis">{from.displayName}</b>
        <span>{preview(db, me, from, msg)}</span>
      </div>
    </div>
  )
}
