import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { courtOf, gamesOf } from '../lib/selectors'
import { gameChip, gameStart, isPast } from '../lib/utils'
import type { Game, Result } from '../types'
import { Empty, PageHead, useUI } from '../components/ui'
import { Countdown, GameTicket } from '../components/GameTicket'
import { IconPlus, IconSearch } from '../components/Icons'
import { hapticResult } from '../lib/haptics'

/** 我的戰績: games I'm in, upcoming first, then finished ones with a self-reported W / L. */
export function Records() {
  const { db, setResult } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const [q, setQ] = useState('')
  // 準備開始 / 已結束: each group folds; both start open
  const [closed, setClosed] = useState<Set<string>>(() => new Set())
  const toggle = (key: string) =>
    setClosed((prev) => {
      const next = new Set(prev)
      if (!next.delete(key)) next.add(key)
      return next
    })

  const query = q.trim().toLowerCase()
  const mine = gamesOf(db, me.id).filter(
    (g) => !query || g.title.toLowerCase().includes(query) || courtOf(db, g).name.toLowerCase().includes(query),
  )
  const upcoming = mine.filter((g) => !isPast(g)).sort((a, b) => gameStart(a).getTime() - gameStart(b).getTime())
  const finished = mine.filter(isPast).sort((a, b) => gameStart(b).getTime() - gameStart(a).getTime())
  const resultOf = (gameId: string) => db.results.find((r) => r.userId === me.id && r.gameId === gameId)?.result

  // the ticket just reported: a green / red gradient sweeps across it from the W / L, then fades
  const [flash, setFlash] = useState<{ id: string; result: Result } | null>(null)
  const flashTimer = useRef<number>(undefined)

  const report = async (g: Game, r: Result | null) => {
    if (r) {
      hapticResult(r === 'win')
      setFlash({ id: g.id, result: r })
      window.clearTimeout(flashTimer.current)
      flashTimer.current = window.setTimeout(() => setFlash(null), 1000)
    }
    const res = await setResult(g.id, r)
    if (!res.ok) toast(res.error)
  }

  return (
    <div className="page">
      <PageHead
        lines={['GAME.', 'RECORD.']}
        label="我的戰績"
        right={
          <Link to="/create" className="head-plus" aria-label="建立球局">
            <IconPlus width={38} height={38} strokeWidth={2.4} />
          </Link>
        }
      />

      <label className="glass-search">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="查詢" aria-label="查詢球局或球場" type="search" />
        <IconSearch width={26} height={26} strokeWidth={2.2} />
      </label>

      {mine.length === 0 ? (
        <Empty>
          {query ? '找不到符合的球局。' : <>還沒有球局紀錄。<br /><Link to="/explore">找周邊的球局 →</Link></>}
        </Empty>
      ) : (
        <>
          {upcoming.length > 0 && (
            <FoldGroup title="準備開始" count={upcoming.length} open={!closed.has('upcoming')} onToggle={() => toggle('upcoming')}>
              {upcoming.map((g) => (
                <GameTicket key={g.id} game={g} chip={gameChip(g)} side={<Countdown game={g} />} />
              ))}
            </FoldGroup>
          )}
          {finished.length > 0 && (
            <FoldGroup title="已結束" count={finished.length} open={!closed.has('finished')} onToggle={() => toggle('finished')}>
              {finished.map((g) => (
                <GameTicket
                  key={g.id}
                  game={g}
                  chip="已結束"
                  className={flash?.id === g.id ? 'wl-flash wl-flash-' + flash.result : ''}
                  side={<ResultPick result={resultOf(g.id)} onPick={(r) => report(g, r)} title={g.title} />} />
              ))}
            </FoldGroup>
          )}
        </>
      )}
    </div>
  )
}

/** A section heading (title, count, chevron) that folds its tickets — same look as the 通知 groups. */
function FoldGroup({ title, count, open, onToggle, children }: { title: string; count: number; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className={'noti-group rec-group' + (open ? ' open' : '')}>
      <button type="button" className="noti-group-head rec-group-head" aria-expanded={open} onClick={onToggle}>
        <h2>{title}</h2>
        <span className="noti-group-count">{count} 場</span>
        <span className="dmenu-chev noti-chev" aria-hidden>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7" /></svg>
        </span>
      </button>
      <div className="dmenu-fold noti-fold">
        <div className="dmenu-clip" inert={!open}>
          <div className="ticket-list">{children}</div>
        </div>
      </div>
    </section>
  )
}

/**
 * Win / loss is self-reported. Not reported yet: a dim W and L to choose from.
 * Reported: only that letter, in colour; tap it again to clear.
 */
function ResultPick({ result, onPick, title }: { result?: Result; onPick: (r: Result | null) => void; title: string }) {
  if (result) {
    const win = result === 'win'
    return (
      <button type="button" className={'wl-mark ' + (win ? 'win' : 'loss')} onClick={() => onPick(null)} aria-label={`${title}：${win ? '勝' : '敗'}，點一下清除`}>
        {win ? 'W' : 'L'}
      </button>
    )
  }
  return (
    <div className="wl-pick" role="group" aria-label={`${title}：回報勝敗`}>
      <button type="button" className="wl-mark" onClick={() => onPick('win')} aria-label="勝">W</button>
      <button type="button" className="wl-mark" onClick={() => onPick('loss')} aria-label="敗">L</button>
    </div>
  )
}
