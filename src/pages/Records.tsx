import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { courtOf, gamesOf } from '../lib/selectors'
import { gameStart, isPast } from '../lib/utils'
import type { Game, Result } from '../types'
import { Empty, PageHead, useUI } from '../components/ui'
import { Countdown, GameTicket } from '../components/GameTicket'
import { IconPlus, IconSearch } from '../components/Icons'

/** 我的戰績: games I'm in, upcoming first, then finished ones with a self-reported W / L. */
export function Records() {
  const { db, setResult } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const [q, setQ] = useState('')

  const query = q.trim().toLowerCase()
  const mine = gamesOf(db, me.id).filter(
    (g) => !query || g.title.toLowerCase().includes(query) || courtOf(db, g).name.toLowerCase().includes(query),
  )
  const upcoming = mine.filter((g) => !isPast(g)).sort((a, b) => gameStart(a).getTime() - gameStart(b).getTime())
  const finished = mine.filter(isPast).sort((a, b) => gameStart(b).getTime() - gameStart(a).getTime())
  const resultOf = (gameId: string) => db.results.find((r) => r.userId === me.id && r.gameId === gameId)?.result

  const report = async (g: Game, r: Result | null) => {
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
            <section>
              <h2 className="home-title">準備開始</h2>
              <div className="ticket-list">
                {upcoming.map((g) => (
                  <GameTicket key={g.id} game={g} chip={g.hostId === me.id ? '我發起的' : '已加入'} side={<Countdown game={g} />} />
                ))}
              </div>
            </section>
          )}
          {finished.length > 0 && (
            <section>
              <h2 className="home-title">已結束</h2>
              <div className="ticket-list">
                {finished.map((g) => (
                  <GameTicket key={g.id} game={g} chip="已結束" side={<ResultPick result={resultOf(g.id)} onPick={(r) => report(g, r)} title={g.title} />} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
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
