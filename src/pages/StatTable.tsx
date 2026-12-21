import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, FormEvent, PointerEvent as ReactPointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { userOf } from '../lib/selectors'
import { uid } from '../lib/utils'
import { buzz, formatClock, parseClock, useWakeLock } from '../lib/gameClock'
import { useLightChrome, useUI } from '../components/ui'
import { IconBack, IconPlus } from '../components/Icons'
import { GamePicker, IconImport, PlayerFace } from './TeamSplit'
import type { Game } from '../types'
import {
  COLORS, COLS, FOUL_OUT, KEY, KIND, OT_MIN, PENALTY, POINTS, TAG, compareRows, compute, describe, isOne, isOver, tracked, elapsedAt, fga, fgm, foulBlock, leftAt, load, mins, pct, periodLabel, playerTag, plen, secondChance, startOf, toBlock, toLimit,
} from '../lib/statTable'
import type { Box, Ev, Kind, P, Saved, Side, Tag, TeamS } from '../lib/statTable'

/**
 * 紀錄台 (SCORER'S TABLE): live box score for both teams.
 *
 * 記錄: tap a player on the floor, then what they did (or the action first, then the player).
 * After a make it asks who assisted, after a miss who rebounded, after a steal who turned it over.
 * Made shots can carry 快攻／禁區／二次進攻 tags (二次進攻 is preset after an offensive rebound).
 * The clock runs per period; playing time, +/- and team fouls come from it and the substitutions.
 * 數據: each team's box score (MIN, PTS, 2P/3P/FT made-attempted, OREB/DREB, AST, STL, BLK, TOV, PF, +/-, EFF, TS%).
 * 比賽: period scores, the lead over time, team comparison (快攻、禁區、二次進攻、板凳得分…) and the play-by-play.
 *
 * Every number is derived from one event log, so 復原 and deleting a play fix everything at once.
 * Rules follow FIBA: penalty from the 5th team foul in a period, 5 personal fouls to foul out,
 * timeouts 2 in the first half, 3 in the second, 1 per overtime. Kept in localStorage.
 */


export function StatTable() {
  useLightChrome()
  const nav = useNavigate()
  const { toast, confirm } = useUI()
  const [st, setSt] = useState<Saved>(load)
  const [now, setNow] = useState(() => Date.now())
  const [tab, setTab] = useState(0)

  useEffect(() => localStorage.setItem(KEY, JSON.stringify(st)), [st])

  const running = st.endAt !== null
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      const t = Date.now()
      setNow(t)
      if (st.endAt! <= t) {
        setSt((s) => ({ ...s, left: 0, endAt: null }))
        buzz()
      }
    }, 200)
    return () => clearInterval(id)
  }, [running, st.endAt])
  useWakeLock(running)

  const box = useMemo(() => compute(st, now), [st, now])
  const live = st.phase === 'live'

  const toggleClock = useCallback(() => {
    const t = Date.now()
    setNow(t)
    setSt((s) => {
      if (s.endAt !== null) return { ...s, left: Math.max(0, s.endAt - t), endAt: null }
      if (s.left <= 0 || s.final) return s
      return { ...s, endAt: t + s.left }
    })
  }, [])

  // keyboard: the space bar starts and stops the clock (not while typing, or with a dialog open)
  useEffect(() => {
    if (!live) return
    const skip = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return true
      if (e.metaKey || e.ctrlKey || e.altKey) return true
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return true
      return !!document.querySelector('.sheet-backdrop')
    }
    const down = (e: KeyboardEvent) => {
      if (skip(e)) return
      e.preventDefault() // no page scroll, and the focused button isn't pressed as well
      if (!e.repeat) toggleClock()
    }
    const up = (e: KeyboardEvent) => !skip(e) && e.preventDefault()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [live, toggleClock])

  const [exporting, setExporting] = useState(false)
  /** `game`: the state to report when it was just changed (終場) and isn't rendered yet */
  const exportPdf = async (game: Saved = st) => {
    if (exporting) return
    setExporting(true)
    try {
      const { buildReport } = await import('../lib/statReport')
      const file = await buildReport(game, Date.now())
      // phones: the share menu (儲存到檔案, LINE…); computers, or if sharing isn't allowed: download
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] })
          return
        } catch (e) {
          if ((e as Error).name === 'AbortError') return
        }
      }
      const url = URL.createObjectURL(file)
      const a = document.createElement('a')
      a.href = url
      a.download = file.name
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      toast('已下載比賽數據 PDF')
    } catch {
      toast('PDF 產生失敗，請再試一次')
    } finally {
      setExporting(false)
    }
  }

  const newGame = async () => {
    if (!(await confirm({ title: '開始新比賽？', message: '這場的比分、數據和紀錄都會清除，名單會保留。', confirmText: '新比賽', danger: true }))) return
    setSt((s) => ({ ...s, phase: 'setup', period: 1, left: s.periodMin * 60_000, endAt: null, events: [], final: false }))
    setTab(0)
  }

  // on every tab (紀錄台、個人數據、其他), at the bottom
  const newGameBtn = <button type="button" className="st-new" onClick={newGame}>開始新比賽</button>

  return (
    <div className="st-page">
      <header className="gmap-head light st-head">
        <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">SCORER'S TABLE</span>
          <span className="gmap-sub">紀錄台</span>
        </h1>
        {!live && (
          <button
            type="button"
            className="ts-split st-head-start"
            onClick={() => {
              const err = startGame(st, setSt)
              if (err) toast(err)
            }}
          >
            開始記錄
          </button>
        )}
        {live && (
          <button type="button" className="ts-copy st-head-pdf" onClick={() => exportPdf()} disabled={exporting} aria-label="匯出比賽數據 PDF">
            <IconPdf size={16} />
            PDF
          </button>
        )}
      </header>

      {!live ? (
        <Setup st={st} setSt={setSt} />
      ) : (
        <div className="st-body">
          <div className="hc-toggle hc-tabs st-tabs" role="tablist" style={{ '--n': 3, '--i': tab } as CSSProperties}>
            <span className="hc-toggle-knob" aria-hidden />
            {['紀錄台', '個人數據', '其他'].map((t, i) => (
              <button key={t} type="button" role="tab" aria-selected={tab === i} onClick={() => setTab(i)}>{t}</button>
            ))}
          </div>
          {tab === 0 && (
            <>
              <Recorder st={st} setSt={setSt} box={box} now={now} setNow={setNow} toggleClock={toggleClock} onExport={exportPdf} />
              <div className="st-end">{newGameBtn}</div>
            </>
          )}
          {tab === 1 && (
            <div className="st-pane">
              {tracked(st).map((s) => <BoxTable key={s} st={st} box={box} side={s} />)}
              <p className="st-legend">
                EFF 效率值 = 得分＋籃板＋助攻＋抄截＋阻攻－投籃未進－罰球未進－失誤
                <br />
                TS% 真實命中率 = 得分 ÷（2 ×（投籃出手＋0.44 × 罰球出手））
                {!box.clockUsed && <><br />上場時間要在「紀錄台」按下計時才會累計。</>}
              </p>
              <div className="st-end">{newGameBtn}</div>
            </div>
          )}
          {tab === 2 && (
            <div className="st-pane">
              {/* wide screens: two independent columns, so a short card leaves no gap beside a tall one;
                  phones keep the order 各節比分 → 比分走勢 → 團隊數據 → 逐筆紀錄 */}
              <div className="st-col st-col-a">
                <PeriodTable st={st} box={box} />
                <TeamCompare st={st} box={box} />
              </div>
              <div className="st-col st-col-b">
                <LeadChart st={st} box={box} now={now} />
                <PlayLog st={st} setSt={setSt} />
              </div>
              <div className="st-end">
                <button type="button" className="ts-split st-export" onClick={() => exportPdf()} disabled={exporting}>
                  <IconPdf />
                  {exporting ? '產生中…' : '匯出比賽數據 PDF'}
                </button>
                {newGameBtn}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/* ---------- 記錄 ---------- */

type Follow = { kind: 'ast' | 'reb' | 'tov'; side: Side; exclude?: string }

function Recorder({ st, setSt, box, now, setNow, toggleClock, onExport }: {
  st: Saved
  setSt: (f: (s: Saved) => Saved) => void
  box: Box
  now: number
  setNow: (n: number) => void
  toggleClock: () => void
  onExport: (game?: Saved) => void
}) {
  const { toast, confirm } = useUI()
  const [sel, setSel] = useState<{ side: Side; pid: string } | null>(null)
  const [pending, setPending] = useState<Kind | null>(null)
  const [tags, setTags] = useState<Tag[]>([])
  const [follow, setFollow] = useState<Follow | null>(null)
  const [subFor, setSubFor] = useState<Side | null>(null)
  const [editing, setEditing] = useState(false)

  const running = st.endAt !== null
  const left = leftAt(st, now)
  const pById = (side: Side, id: string) => st.teams[side].players.find((p) => p.id === id)
  const lastEv = st.events[st.events.length - 1]

  const push = (e: Omit<Ev, 'id' | 't' | 'period' | 'clock'>) => {
    const t = Date.now()
    setNow(t)
    setSt((s) => ({ ...s, events: [...s.events, { ...e, id: uid(), t: elapsedAt(s, t), period: s.period, clock: leftAt(s, t) }] }))
  }

  const record = (k: Kind, side: Side, pid: string) => {
    const made = k === '2m' || k === '3m'
    push({ k, team: side, pid, tags: made && tags.length ? tags.filter((g) => g !== 'pt' || k === '2m') : undefined })
    navigator.vibrate?.(POINTS[k] ? 18 : 10)
    setSel(null)
    setPending(null)
    setTags([])
    if (made) setFollow({ kind: 'ast', side, exclude: pid })
    else if (k === '2x' || k === '3x' || k === 'fx') setFollow({ kind: 'reb', side })
    else if (k === 'stl' && !isOne(st)) setFollow({ kind: 'tov', side: (1 - side) as Side })
    else setFollow(null)
    if (k === 'pf') {
      const fouls = (box.lines[side].get(pid)?.pf ?? 0) + 1
      const p = pById(side, pid)
      if (fouls >= FOUL_OUT) {
        toast(`${p?.name ?? '球員'} ${FOUL_OUT} 犯離場，請換人`)
        setSubFor(side)
      } else if (fouls === FOUL_OUT - 1) toast(`${p?.name ?? '球員'} 已 ${fouls} 犯`)
    }
  }

  const tapPlayer = (side: Side, pid: string) => {
    setFollow(null)
    if (pending) return record(pending, side, pid)
    if (sel?.pid === pid) return setSel(null)
    setSel({ side, pid })
    setTags(secondChance(st.events, side) ? ['sc'] : [])
  }
  const tapAction = (k: Kind) => {
    setFollow(null)
    if (sel) return record(k, sel.side, sel.pid)
    setPending((p) => (p === k ? null : k))
  }
  const toggleTag = (g: Tag) => setTags((t) => (t.includes(g) ? t.filter((x) => x !== g) : [...t, g]))

  const answerFollow = (side: Side, pid: string) => {
    if (!follow) return
    const k: Kind = follow.kind === 'ast' ? 'ast' : follow.kind === 'tov' ? 'tov' : side === follow.side ? 'or' : 'dr'
    push({ k, team: side, pid })
    navigator.vibrate?.(10)
    setFollow(null)
    // an offensive rebound: the next make is probably a second-chance one
    if (k === 'or') setTags(['sc'])
  }

  const undo = () => {
    if (!lastEv) return
    setSt((s) => {
      const events = s.events.slice(0, -1)
      // undoing 終場 reopens the game; undoing a period's end goes back into that period
      if (lastEv.k === 'end' && s.final) return { ...s, events, final: false }
      if (lastEv.k === 'end' && s.period > lastEv.period) return { ...s, events, period: lastEv.period, left: lastEv.clock, endAt: null }
      return { ...s, events }
    })
    setFollow(null)
    navigator.vibrate?.([30, 40, 30])
    toast(`已復原：${describe(st, lastEv)}`)
  }

  const timeout = async (side: Side) => {
    const used = st.events.filter((e) => e.k === 'to' && e.team === side && toBlock(st, e.period) === toBlock(st, st.period)).length
    const limit = toLimit(st, st.period)
    if (used >= limit && !(await confirm({ title: '暫停已用完', message: `${st.teams[side].name} 這個時段的 ${limit} 次暫停都用了，還是要記一次嗎？`, confirmText: '記錄' }))) return
    if (running) toggleClock()
    push({ k: 'to', team: side })
    toast(`${st.teams[side].name} 喊暫停`)
  }

  /** closes the current period: the time left on its clock isn't credited to anyone */
  const endEvent = (s: Saved, t: number): Ev => ({ id: uid(), k: 'end', team: 0, t: elapsedAt(s, t), period: s.period, clock: leftAt(s, t) })

  const nextPeriod = async () => {
    if (st.final) return onExport()
    const [a, b] = [box.teams[0].score, box.teams[1].score]
    const last = st.period >= st.periods
    if (last && a !== b) {
      const rest = left > 0 ? `\n時間還剩 ${formatClock(left)}，結束後就不再計時。` : ''
      const ok = await confirm({
        title: '結束比賽？',
        message: `${st.teams[0].name} ${a} : ${b} ${st.teams[1].name}${rest}\n結束後會匯出比賽數據 PDF，之後也能在「其他」分頁再匯出。`,
        confirmText: '結束並匯出 PDF',
      })
      if (!ok) return
      const t = Date.now()
      setNow(t)
      const done: Saved = { ...st, final: true, left: leftAt(st, t), endAt: null, events: [...st.events, endEvent(st, t)] }
      setSt(() => done)
      setFollow(null)
      onExport(done)
      return
    }
    const next = periodLabel(st, st.period + 1, true)
    const msg = left > 0 ? `${periodLabel(st, st.period, true)}還剩 ${formatClock(left)}，要直接進入${next}嗎？` : `進入${next}，時間重設為 ${st.period + 1 > st.periods ? OT_MIN : st.periodMin} 分鐘。`
    if (!(await confirm({ title: last ? '平手，進入延長賽？' : `進入${next}？`, message: msg, confirmText: '下一節' }))) return
    const t = Date.now()
    setNow(t)
    setSt((s) => ({ ...s, period: s.period + 1, left: plen(s, s.period + 1), endAt: null, events: [...s.events, endEvent(s, t)] }))
    setFollow(null)
  }
  const commitTime = (text: string) => {
    setEditing(false)
    const total = parseClock(text)
    if (total === null) {
      if (text.trim()) toast('請輸入時間，例如 8 或 7:32')
      return
    }
    const ms = Math.min(total * 1000, plen(st, st.period))
    if (total * 1000 > plen(st, st.period)) toast(`一節最多 ${plen(st, st.period) / 60000} 分鐘`)
    setSt((s) => ({ ...s, left: ms, endAt: null }))
  }

  const subDone = (side: Side, next: string[], added: P[]) => {
    setSubFor(null)
    const cur = box.on[side]
    const outs = cur.filter((id) => !next.includes(id))
    const ins = next.filter((id) => !cur.includes(id))
    const t = Date.now()
    setNow(t)
    setSt((s) => {
      const teams = [...s.teams] as Saved['teams']
      if (added.length) teams[side] = { ...teams[side], players: [...teams[side].players, ...added] }
      const evs: Ev[] = []
      for (let i = 0; i < Math.max(outs.length, ins.length); i++) {
        evs.push({ id: uid(), k: 'sub', team: side, out: outs[i], in: ins[i], t: elapsedAt(s, t), period: s.period, clock: leftAt(s, t) })
      }
      return { ...s, teams, events: [...s.events, ...evs] }
    })
    if (sel && sel.side === side && !next.includes(sel.pid)) setSel(null)
  }

  const fouls = (side: Side) => st.events.filter((e) => e.k === 'pf' && e.team === side && foulBlock(st, e.period) === foulBlock(st, st.period)).length
  const tos = (side: Side) => st.events.filter((e) => e.k === 'to' && e.team === side && toBlock(st, e.period) === toBlock(st, st.period)).length
  const selP = sel ? pById(sel.side, sel.pid) : undefined
  const ended = isOver(st, box, now)

  const side = (s: Side) => {
    const f = fouls(s)
    const used = tos(s)
    const limit = toLimit(st, st.period)
    return (
      <div className={'st-side' + (s === 1 ? ' right' : '')} style={{ '--team': COLORS[s] } as CSSProperties}>
        <b className="st-tname ellipsis">{st.teams[s].name}</b>
        <span className="st-score" key={box.teams[s].score}>{box.teams[s].score}</span>
        <div className="st-fouls" aria-label={`本節團隊犯規 ${f} 次${f >= PENALTY ? '，已進入加罰' : ''}`}>
          {/* five dots; the 5th team foul turns them all red and the label into 加罰 */}
          <span className={f >= PENALTY ? 'st-bonus-label' : ''}>{f >= PENALTY ? '加罰' : '犯規'}</span>
          <span className={'st-dots' + (f >= PENALTY ? ' bonus' : '')} aria-hidden>
            {Array.from({ length: PENALTY }, (_, i) => <i key={i} className={i < f ? 'on' : ''} />)}
          </span>
        </div>
        <button type="button" className={'st-to' + (used >= limit ? ' out' : '')} onClick={() => timeout(s)} aria-label={`${st.teams[s].name} 喊暫停，已用 ${used} 次，共 ${limit} 次`}>
          暫停 <b>{Math.max(0, limit - used)}</b>
        </button>
      </div>
    )
  }

  const floor = (s: Side) => {
    const on = box.on[s]
    const empty = Math.max(0, st.size - on.length)
    return (
      <section className="st-floor" style={{ '--team': COLORS[s] } as CSSProperties} aria-label={`${st.teams[s].name} 場上球員`}>
        <div className="st-floor-head">
          <h2 className="ellipsis">{st.teams[s].name}</h2>
          <button type="button" className="st-sub-btn" onClick={() => setSubFor(s)}>換人</button>
        </div>
        <div className="st-chips" style={{ '--cols': st.size } as CSSProperties}>
          {on.map((id) => {
            const p = pById(s, id)
            const l = box.lines[s].get(id)
            const isFollow = follow && (follow.kind === 'reb' || follow.side === s) && follow.exclude !== id
            return (
              <button
                key={id}
                type="button"
                className={'st-chip' + (sel?.pid === id ? ' on' : '') + ((l?.pf ?? 0) >= FOUL_OUT ? ' out' : '') + (isFollow ? ' ask' : '')}
                onClick={() => (isFollow ? answerFollow(s, id) : tapPlayer(s, id))}
                aria-pressed={sel?.pid === id}
                aria-label={`${playerTag(p)}，${l?.pts ?? 0} 分，${l?.pf ?? 0} 犯`}
              >
                <span className="st-num">{p?.num || [...(p?.name ?? '?')][0]}</span>
                <span className="st-pname">{p?.name ?? '—'}</span>
                <span className="st-pline">{l?.pts ?? 0}分 · {l?.pf ?? 0}犯</span>
              </button>
            )
          })}
          {Array.from({ length: empty }, (_, i) => (
            <button key={'e' + i} type="button" className="st-chip empty" onClick={() => setSubFor(s)} aria-label="空位，點一下換人上場">
              <IconPlus width={18} height={18} strokeWidth={2.4} />
            </button>
          ))}
        </div>
      </section>
    )
  }

  const act = (k: Kind, big: string, small: string, cls = '') => (
    <button type="button" className={`st-act ${cls}` + (pending === k ? ' pending' : '')} onClick={() => tapAction(k)}>
      <b>{big}</b>
      <small>{small}</small>
    </button>
  )

  /** one-team mode: the opponent is only a score, team fouls and timeouts */
  const oppScore = (k: Kind) => {
    push({ k, team: 1 })
    navigator.vibrate?.(k === 'pf' ? 10 : 18)
    setFollow(null)
    setSel(null)
    setPending(null)
    setTags([])
  }
  const opponent = (
    <section className="st-opp" style={{ '--team': COLORS[1] } as CSSProperties} aria-label={`${st.teams[1].name} 得分與犯規`}>
      <div className="st-floor-head">
        <h2 className="ellipsis">{st.teams[1].name}</h2>
        <span className="st-opp-note">對手只記比分與犯規</span>
      </div>
      <div className="st-opp-btns">
        <button type="button" onClick={() => oppScore('fm')} aria-label={`${st.teams[1].name} 得 1 分`}>+1</button>
        <button type="button" onClick={() => oppScore('2m')} aria-label={`${st.teams[1].name} 得 2 分`}>+2</button>
        <button type="button" onClick={() => oppScore('3m')} aria-label={`${st.teams[1].name} 得 3 分`}>+3</button>
        <button type="button" className="foul" onClick={() => oppScore('pf')}>犯規</button>
      </div>
    </section>
  )

  const prompt = follow
    ? follow.kind === 'ast' ? '誰助攻？' : follow.kind === 'tov' ? '誰失誤？' : '誰搶到籃板？'
    : pending ? `${KIND[pending]}：點選球員` : selP ? `${playerTag(selP)}：選擇動作` : '先點選場上球員，再點動作'

  return (
    <div className="st-live">
      <div className="st-rec">
        <section className="st-board" aria-label="比分">
          {side(0)}
          <div className="st-mid">
            <span className="st-period">{st.final ? '終場' : periodLabel(st, st.period)}</span>
            {editing ? (
              <TimeInput initial={formatClock(left)} onDone={commitTime} />
            ) : (
              <button type="button" className={'st-time' + (left === 0 ? ' done' : '')} onClick={() => { if (running) toggleClock(); setEditing(true) }} aria-label={`剩餘 ${formatClock(left)}，點一下修改時間`}>
                {formatClock(left)}
              </button>
            )}
            <div className="st-clock-btns">
              <button type="button" className="st-play" onClick={toggleClock} disabled={left === 0} aria-label={running ? '暫停計時' : '開始計時'} aria-keyshortcuts="Space" title="空白鍵：開始／暫停">
                {running ? (
                  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden><rect x="2" y="1" width="3.6" height="12" rx="1" fill="currentColor" /><rect x="8.4" y="1" width="3.6" height="12" rx="1" fill="currentColor" /></svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden><path d="M3 1.2v11.6L12.4 7z" fill="currentColor" /></svg>
                )}
              </button>
              {!running && (
                <button type="button" className="st-next" onClick={nextPeriod}>{st.final ? '匯出 PDF' : ended ? '終場' : '下一節'}</button>
              )}
            </div>
          </div>
          {side(1)}
        </section>
        <p className="st-key" aria-hidden><kbd>空白鍵</kbd> 開始／暫停計時</p>

        {/* wide screens: players on the left, prompt + tags + buttons on the right */}
        <div className="st-rec-main">
        <div className="st-rec-floors">
        {floor(0)}
        {isOne(st) ? opponent : floor(1)}
        </div>

        <div className="st-rec-acts">
        <div className={'st-prompt' + (follow ? ' follow' : '')} aria-live="polite">
          <span>{prompt}</span>
          {follow && <button type="button" onClick={() => setFollow(null)}>略過</button>}
          {!follow && (sel || pending) && <button type="button" onClick={() => { setSel(null); setPending(null) }}>取消</button>}
        </div>

        <div className="st-tags" role="group" aria-label="得分標記（套用到下一個進球）">
          {(Object.keys(TAG) as Tag[]).map((g) => (
            <button key={g} type="button" className={tags.includes(g) ? 'on' : ''} onClick={() => toggleTag(g)} aria-pressed={tags.includes(g)}>
              {TAG[g]}
            </button>
          ))}
        </div>

        <div className="st-pad">
          {act('2m', '+2', '兩分進', 'make')}
          {act('2x', '2', '兩分未進', 'miss')}
          {act('3m', '+3', '三分進', 'make')}
          {act('3x', '3', '三分未進', 'miss')}
          {act('fm', '+1', '罰球進', 'make')}
          {act('fx', '1', '罰球未進', 'miss')}
          {act('or', '進攻', '籃板')}
          {act('dr', '防守', '籃板')}
          {act('ast', '助攻', 'AST')}
          {act('stl', '抄截', 'STL')}
          {act('blk', '阻攻', 'BLK')}
          {act('tov', '失誤', 'TOV', 'bad')}
          {act('pf', '犯規', 'FOUL', 'bad wide')}
          <button type="button" className="st-act undo wide" onClick={undo} disabled={!lastEv}>
            <b>復原</b>
            <small>UNDO</small>
          </button>
        </div>

        {lastEv && (
          <p className="st-last">
            <em>{periodLabel(st, lastEv.period)} {formatClock(lastEv.clock)}</em>
            {describe(st, lastEv)}
          </p>
        )}
        </div>
        </div>
      </div>

      <aside className={'st-aside wide-only' + (isOne(st) ? ' solo' : '')} aria-label="即時數據">
        {/* one team: there is room for every column */}
        {tracked(st).map((s) => <BoxTable key={s} st={st} box={box} side={s} compact={!isOne(st)} />)}
      </aside>

      {subFor !== null && (
        <SubSheet st={st} box={box} side={subFor} onCancel={() => setSubFor(null)} onDone={(next, added) => subDone(subFor, next, added)} />
      )}
    </div>
  )
}

function TimeInput({ initial, onDone }: { initial: string; onDone: (v: string) => void }) {
  const [v, setV] = useState('')
  const done = useRef(false)
  const finish = (text: string) => {
    if (done.current) return
    done.current = true
    onDone(text)
  }
  return (
    <input
      className="st-time st-time-input"
      autoFocus
      inputMode="numeric"
      enterKeyHint="done"
      maxLength={5}
      placeholder={initial}
      value={v}
      onChange={(e) => setV(e.target.value.replace(/[^\d:]/g, ''))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(v)
        if (e.key === 'Escape') finish('')
      }}
      onBlur={() => finish(v)}
      aria-label="輸入剩餘時間（分鐘，或 分:秒）"
    />
  )
}

/** 換人: tap players on or off the floor; new players can be added here too. */
function SubSheet({ st, box, side, onCancel, onDone }: {
  st: Saved
  box: Box
  side: Side
  onCancel: () => void
  onDone: (next: string[], added: P[]) => void
}) {
  const { toast } = useUI()
  const [next, setNext] = useState<string[]>(box.on[side])
  const [added, setAdded] = useState<P[]>([])
  const [name, setName] = useState('')
  const [num, setNum] = useState('')
  const players = [...st.teams[side].players, ...added]

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const toggle = (id: string) => {
    if (next.includes(id)) return setNext(next.filter((x) => x !== id))
    if (next.length >= st.size) return toast(`場上最多 ${st.size} 人，先點一位下場`)
    setNext([...next, id])
  }
  const add = (e: FormEvent) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    setAdded((a) => [...a, { id: uid(), name: n.slice(0, 20), num: num.slice(0, 2) }])
    setName('')
    setNum('')
  }

  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <div className="sheet st-sheet" role="dialog" aria-modal="true" aria-labelledby="st-sub-title" onClick={(e) => e.stopPropagation()} style={{ '--team': COLORS[side] } as CSSProperties}>
        <div className="ts-sheet-head">
          <h2 id="st-sub-title">{st.teams[side].name} 換人<b>{next.length}/{st.size}</b></h2>
        </div>
        <p className="st-sheet-hint">點球員切換上場／下場，按「完成」一次記錄。</p>
        <ul className="st-sub-list">
          {players.map((p) => {
            const l = box.lines[side].get(p.id)
            const isOn = next.includes(p.id)
            const out = (l?.pf ?? 0) >= FOUL_OUT
            return (
              <li key={p.id}>
                <button type="button" className={'st-sub' + (isOn ? ' on' : '') + (out ? ' out' : '')} onClick={() => toggle(p.id)} aria-pressed={isOn}>
                  <span className="st-num">{p.num || [...p.name][0]}</span>
                  <span className="st-sub-name ellipsis">{p.name}</span>
                  <span className="st-sub-meta">{l ? `${mins(l.ms)} · ${l.pts}分 · ${l.pf}犯` : '新加入'}</span>
                  <em>{out ? '犯滿' : isOn ? '場上' : '板凳'}</em>
                </button>
              </li>
            )
          })}
        </ul>
        <form className="ts-add st-add" onSubmit={add}>
          <input className="st-num-input" value={num} onChange={(e) => setNum(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="#" inputMode="numeric" aria-label="背號" />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="新增球員" aria-label="新增球員名字" maxLength={20} enterKeyHint="done" />
          <button type="submit" className="ts-add-btn" disabled={!name.trim()} aria-label="加入球員">
            <IconPlus width={22} height={22} strokeWidth={2.6} />
          </button>
        </form>
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>取消</button>
          <button type="button" className="btn btn-primary" onClick={() => onDone(next, added)}>完成</button>
        </div>
      </div>
    </div>
  )
}

/* ---------- 數據 ---------- */

const COMPACT = ['時間', '得分', '籃板', '助攻', '抄截', '阻攻', '失誤', '犯規', '+/-', 'EFF']

function BoxTable({ st, box, side, compact = false }: { st: Saved; box: Box; side: Side; compact?: boolean }) {
  const team = st.teams[side]
  const on = new Set(box.on[side])
  const starters = new Set(team.starters)
  const cols = compact ? COLS.filter((c) => COMPACT.includes(c.h)) : COLS
  const rows = team.players.filter((p) => box.lines[side].has(p.id))
  const t = box.teams[side].line
  return (
    <section className={'st-box' + (compact ? ' compact' : '')} style={{ '--team': COLORS[side] } as CSSProperties}>
      <header className="st-box-head">
        <h2 className="ellipsis">{team.name}</h2>
        <span className="st-box-score">{box.teams[side].score}</span>
      </header>
      <div className="st-table-wrap">
        <table className="st-table">
          <thead>
            <tr>
              <th scope="col" className="st-th-name">球員</th>
              {cols.map((c) => <th key={c.h} scope="col" title={c.title}>{c.h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const l = box.lines[side].get(p.id)!
              return (
                <tr key={p.id} className={l.pf >= FOUL_OUT ? 'out' : ''}>
                  <th scope="row" className="st-th-name">
                    <span className="st-row-name">
                      <i className={'st-oncourt' + (on.has(p.id) ? ' on' : '')} aria-label={on.has(p.id) ? '場上' : undefined} />
                      {p.num && <b className="st-row-num">#{p.num}</b>}
                      <span className="ellipsis">{p.name}</span>
                      {starters.has(p.id) && <small>先發</small>}
                    </span>
                  </th>
                  {cols.map((c) => <td key={c.h}>{c.v(l)}</td>)}
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="st-th-name">全隊</th>
              {cols.map((c) => <td key={c.h}>{c.h === '時間' ? '' : c.v(t)}</td>)}
            </tr>
            {!compact && (
              <tr className="st-pct">
                <th scope="row" className="st-th-name">命中率</th>
                {cols.map((c) => (
                  <td key={c.h}>
                    {c.h === '投籃' ? pct(fgm(t), fga(t)) : c.h === '兩分' ? pct(t.m2, t.a2) : c.h === '三分' ? pct(t.m3, t.a3) : c.h === '罰球' ? pct(t.fm, t.fa) : ''}
                  </td>
                ))}
              </tr>
            )}
          </tfoot>
        </table>
      </div>
    </section>
  )
}

/* ---------- 比賽 ---------- */

function PeriodTable({ st, box }: { st: Saved; box: Box }) {
  const n = Math.max(st.period, st.periods)
  const ps = Array.from({ length: n }, (_, i) => i + 1)
  return (
    <section className="st-card">
      <h2 className="st-card-title">各節比分</h2>
      <div className="st-table-wrap">
        <table className="st-table st-periods">
          <thead>
            <tr>
              <th scope="col" className="st-th-name">隊伍</th>
              {ps.map((p) => <th key={p} scope="col" className={p === st.period ? 'cur' : ''}>{periodLabel(st, p)}</th>)}
              <th scope="col">總分</th>
            </tr>
          </thead>
          <tbody>
            {([0, 1] as Side[]).map((s) => (
              <tr key={s} style={{ '--team': COLORS[s] } as CSSProperties}>
                <th scope="row" className="st-th-name"><span className="st-row-name"><i className="st-swatch" />{st.teams[s].name}</span></th>
                {ps.map((p) => <td key={p} className={p === st.period ? 'cur' : ''}>{p > st.period ? '' : box.teams[s].byPeriod[p - 1] ?? 0}</td>)}
                <td className="st-total">{box.teams[s].score}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/** 比分走勢: the score margin over game time, as a step line — above the line TEAM A leads, below TEAM B. */
function LeadChart({ st, box, now }: { st: Saved; box: Box; now: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 340
  const H = 170
  const padL = 26
  const padR = 8
  const padT = 14
  const padB = 22
  const pts = box.trend
  const nP = Math.max(st.period, st.periods)
  // with the clock: x is game time; without it (a pickup game nobody timed): plays evenly spaced
  const timed = box.clockUsed
  const end = timed ? Math.max(startOf(st, nP + 1), 1) : Math.max(pts.length, 10)
  const keyOf = (i: number) => (timed ? pts[i].t : i)
  const lastKey = timed ? Math.max(elapsedAt(st, now), pts[pts.length - 1].t) : pts.length - 1
  const startKey = (p: number) => {
    if (timed) return startOf(st, p)
    if (p > st.period) return end
    const i = pts.findIndex((q, j) => j > 0 && q.period >= p)
    return i < 0 ? lastKey + (p === st.period ? 0.5 : 0) : i - 0.5
  }
  const maxAbs = Math.max(4, ...pts.map((p) => Math.abs(p.a - p.b)))
  const top = Math.ceil(Math.max(4, maxAbs) / 4) * 4 // ticks at whole points
  const x = (k: number) => padL + (Math.max(0, Math.min(k, end)) / end) * (W - padL - padR)
  const y = (d: number) => padT + ((top - d) / (2 * top)) * (H - padT - padB)
  const y0 = y(0)
  let d = `M${x(0)},${y0}`
  pts.forEach((p, i) => {
    if (i) d += ` H${x(keyOf(i))}`
    d += ` V${y(p.a - p.b)}`
  })
  d += ` H${x(lastKey)}`
  const area = `${d} V${y0} Z`
  const bounds = Array.from({ length: nP }, (_, i) => i + 1)

  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const k = ((((e.clientX - r.left) / r.width) * W - padL) / (W - padL - padR)) * end
    if (k < 0 || k > lastKey + (timed ? 0 : 0.5)) return setHover(null)
    let i = 0
    while (i + 1 < pts.length && keyOf(i + 1) <= k + (timed ? 0 : 0.5)) i++
    setHover(i)
  }
  const h = hover !== null ? pts[hover] : null

  return (
    <section className="st-card">
      <h2 className="st-card-title">比分走勢</h2>
      <div className="st-legend-row" aria-hidden>
        <span style={{ '--team': COLORS[0] } as CSSProperties}><i className="st-swatch" />{st.teams[0].name} 領先</span>
        <span style={{ '--team': COLORS[1] } as CSSProperties}><i className="st-swatch" />{st.teams[1].name} 領先</span>
      </div>
      <div className="st-chart">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`比分差距走勢，最大領先 ${st.teams[0].name} ${box.teams[0].maxLead} 分、${st.teams[1].name} ${box.teams[1].maxLead} 分`} onPointerMove={move} onPointerLeave={() => setHover(null)}>
          <defs>
            <clipPath id="st-clip-a"><rect x="0" y="0" width={W} height={y0} /></clipPath>
            <clipPath id="st-clip-b"><rect x="0" y={y0} width={W} height={H - y0} /></clipPath>
          </defs>
          {[top, top / 2, -top / 2, -top].map((v) => (
            <g key={v}>
              <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} className="st-grid" />
              <text x={padL - 5} y={y(v) + 3} className="st-axis" textAnchor="end">{Math.abs(v)}</text>
            </g>
          ))}
          {bounds.map((p) => {
            const a = p === 1 ? 0 : startKey(p)
            const b = p === nP ? end : startKey(p + 1)
            return (
              <g key={p}>
                {p > 1 && a < end && <line x1={x(a)} x2={x(a)} y1={padT} y2={H - padB} className="st-grid dash" />}
                {b > a && <text x={(x(a) + x(b)) / 2} y={H - 6} className="st-axis" textAnchor="middle">{periodLabel(st, p)}</text>}
              </g>
            )
          })}
          <path d={area} fill={COLORS[0]} opacity=".22" clipPath="url(#st-clip-a)" />
          <path d={area} fill={COLORS[1]} opacity=".22" clipPath="url(#st-clip-b)" />
          <line x1={padL} x2={W - padR} y1={y0} y2={y0} className="st-zero" />
          <path d={d} className="st-line" />
          {h && (
            <g>
              <line x1={x(keyOf(hover!))} x2={x(keyOf(hover!))} y1={padT} y2={H - padB} className="st-cross" />
              <circle cx={x(keyOf(hover!))} cy={y(h.a - h.b)} r="4" className="st-dot" />
            </g>
          )}
        </svg>
        {h && (
          <div className="st-tip" style={{ left: `${(x(keyOf(hover!)) / W) * 100}%` }}>
            <small>{hover ? `${periodLabel(st, h.period)} ${formatClock(h.clock)}` : '開賽'}</small>
            <b>{h.a} : {h.b}</b>
          </div>
        )}
      </div>
      <p className="st-chart-note">領先易手 {box.leadChanges} 次 · 平手 {box.ties} 次</p>
    </section>
  )
}

function TeamCompare({ st, box }: { st: Saved; box: Box }) {
  const rows = compareRows(st, box)
  if (isOne(st)) {
    // only our team's numbers; the team-level ones (領先、犯規、暫停) also show the opponent's
    return (
      <section className="st-card">
        <h2 className="st-card-title">團隊數據</h2>
        <div className="st-vs-head">
          <b style={{ '--team': COLORS[0] } as CSSProperties}><i className="st-swatch" />{st.teams[0].name}</b>
        </div>
        <dl className="st-compare st-solo">
          {rows.map((r) => (
            <div key={r.label} className="st-solo-row">
              <dt>{r.label}</dt>
              <dd>
                {r.text?.[0] ?? r.v[0]}
                {r.team && <small>{st.teams[1].name} {r.v[1]}</small>}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    )
  }
  return (
    <section className="st-card">
      <h2 className="st-card-title">團隊數據</h2>
      <div className="st-vs-head">
        <b style={{ '--team': COLORS[0] } as CSSProperties}><i className="st-swatch" />{st.teams[0].name}</b>
        <b style={{ '--team': COLORS[1] } as CSSProperties}>{st.teams[1].name}<i className="st-swatch" /></b>
      </div>
      <dl className="st-compare">
        {rows.map((r) => {
          const sum = r.v[0] + r.v[1]
          return (
            <div key={r.label} className="st-cmp">
              <dd>{r.text?.[0] ?? r.v[0]}</dd>
              <dt>{r.label}</dt>
              <dd>{r.text?.[1] ?? r.v[1]}</dd>
              <span className="st-bar" aria-hidden>
                <i style={{ width: `${sum ? (r.v[0] / sum) * 100 : 0}%`, background: COLORS[0] }} />
                <i style={{ width: `${sum ? (r.v[1] / sum) * 100 : 0}%`, background: COLORS[1] }} />
              </span>
            </div>
          )
        })}
      </dl>
    </section>
  )
}

function PlayLog({ st, setSt }: { st: Saved; setSt: (f: (s: Saved) => Saved) => void }) {
  const { confirm } = useUI()
  const [all, setAll] = useState(false)
  const list = [...st.events].reverse()
  const shown = all ? list : list.slice(0, 30)
  const remove = async (e: Ev) => {
    const msg = e.k === 'sub' ? '刪掉換人紀錄會改變之後的上場時間與正負值。' : '所有數據會重新計算。'
    if (await confirm({ title: `刪除「${describe(st, e)}」？`, message: msg, confirmText: '刪除', danger: true })) {
      setSt((s) => ({ ...s, events: s.events.filter((x) => x.id !== e.id) }))
    }
  }
  return (
    <section className="st-card">
      <h2 className="st-card-title">逐筆紀錄<small>{st.events.length}</small></h2>
      {list.length ? (
        <ol className="st-log">
          {shown.map((e) => (
            <li key={e.id} style={{ '--team': COLORS[e.team] } as CSSProperties} className={POINTS[e.k] ? 'score' : ''}>
              <em>{periodLabel(st, e.period)} {formatClock(e.clock)}</em>
              <span>{describe(st, e)}</span>
              <button type="button" onClick={() => remove(e)} aria-label={`刪除 ${describe(st, e)}`}>
                <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="st-muted">還沒有紀錄。</p>
      )}
      {!all && list.length > 30 && <button type="button" className="st-more" onClick={() => setAll(true)}>顯示全部 {list.length} 筆</button>}
    </section>
  )
}

/* ---------- 設定 (before tip-off) ---------- */

interface SplitSaved {
  roster: { id: string; name: string; userId?: string }[]
  teams: string[][]
}

/** setup → live: every tracked team needs players; no starters picked means the first ones on the list start.
 *  Returns the reason it can't start, if any. Used by the setup's own button and the header one on desktop. */
function startGame(st: Saved, setSt: (f: (s: Saved) => Saved) => void): string | null {
  for (const s of tracked(st)) {
    if (!st.teams[s].players.length) return `${st.teams[s].name} 還沒有球員`
  }
  setSt((s) => {
    const teams = s.teams.map((t) => {
      const valid = t.starters.filter((id) => t.players.some((p) => p.id === id)).slice(0, s.size)
      return { ...t, starters: valid.length ? valid : t.players.slice(0, s.size).map((p) => p.id) }
    }) as Saved['teams']
    return { ...s, teams, phase: 'live', period: 1, left: s.periodMin * 60_000, endAt: null, events: [], startedAt: Date.now(), final: false }
  })
  navigator.vibrate?.([20, 40, 20])
  return null
}

function Setup({ st, setSt }: { st: Saved; setSt: (f: (s: Saved) => Saved) => void }) {
  const { db } = useStore()
  const { toast, confirm } = useUI()
  const [importFor, setImportFor] = useState<Side | null>(null)

  const split = useMemo(() => {
    try {
      const s = JSON.parse(localStorage.getItem('hooperally.teamsplit') ?? 'null') as SplitSaved | null
      if (s && Array.isArray(s.teams) && s.teams.filter((t) => t.length).length >= 2) return s
    } catch {
      /* none */
    }
    return null
  }, [])

  const setTeam = (side: Side, f: (t: TeamS) => TeamS) =>
    setSt((s) => {
      const teams = [...s.teams] as Saved['teams']
      teams[side] = f(teams[side])
      return { ...s, teams }
    })

  const importSplit = async () => {
    if (!split) return
    const one = isOne(st)
    const sides = tracked(st)
    if (sides.some((i) => st.teams[i].players.length) && !(await confirm({ title: '用分隊器結果取代名單？', message: one ? '目前的名單會被分隊器的 TEAM A 取代。' : '兩隊目前的名單會被 TEAM A、TEAM B 取代。', confirmText: '取代' }))) return
    const byId = new Map(split.roster.map((p) => [p.id, p]))
    setSt((s) => {
      const teams = [0, 1].map((i) => {
        if (!sides.includes(i as Side)) return s.teams[i] // one-team mode: the opponent stays a name
        const players = (split.teams[i] ?? []).map((id) => byId.get(id)).filter((p) => !!p).map((p) => ({ id: uid(), name: p.name, num: '', userId: p.userId }))
        return { name: `TEAM ${String.fromCharCode(65 + i)}`, players, starters: players.slice(0, s.size).map((p) => p.id) }
      }) as Saved['teams']
      return { ...s, teams }
    })
    toast(one ? '已匯入分隊器的 TEAM A' : '已匯入分隊器的 TEAM A、TEAM B')
  }

  const importGame = (g: Game) => {
    const side = importFor!
    setImportFor(null)
    const taken = new Set(st.teams.flatMap((t) => t.players.map((p) => p.userId)).filter(Boolean))
    const fresh = g.playerIds
      .map((id) => userOf(db, id))
      .filter((u) => !!u && !taken.has(u.id))
      .map((u) => ({ id: uid(), name: u!.displayName, num: '', userId: u!.id }))
    if (!fresh.length) return toast('這場球局的 Hooper 都已在名單裡')
    setTeam(side, (t) => ({ ...t, players: [...t.players, ...fresh] }))
    toast(`已匯入 ${fresh.length} 位 Hooper，不在這隊的可以移除`)
  }

  const start = () => {
    const err = startGame(st, setSt)
    if (err) toast(err)
  }

  const rules = (patch: Partial<Saved>) => setSt((s) => ({ ...s, ...patch }))
  const one = isOne(st)
  /** the opponent's default name follows the mode: TEAM B ↔ 對手 */
  const setMode = (mode: 'both' | 'one') =>
    setSt((s) => {
      const name = s.teams[1].name
      const rename = mode === 'one' ? (name === 'TEAM B' ? '對手' : name) : name === '對手' ? 'TEAM B' : name
      return { ...s, mode, teams: [s.teams[0], { ...s.teams[1], name: rename }] }
    })

  return (
    <div className="st-setup">
      <section className="st-mode" aria-label="要記錄哪些隊伍">
        <h2>要記錄哪些隊伍？</h2>
        <div className="st-mode-opts" role="radiogroup">
          <button type="button" role="radio" aria-checked={!one} className={!one ? 'on' : ''} onClick={() => setMode('both')}>
            <b>兩隊都記</b>
            <small>兩隊每位球員的數據</small>
          </button>
          <button type="button" role="radio" aria-checked={one} className={one ? 'on' : ''} onClick={() => setMode('one')}>
            <b>只記一隊</b>
            <small>只記自己這隊的球員，對手只記比分與犯規</small>
          </button>
        </div>
      </section>

      {split && (
        <button type="button" className="ts-roster-pill st-split-pill" onClick={importSplit}>
          匯入分隊器結果
        </button>
      )}

      <div className="st-setup-teams">
        <TeamEditor st={st} side={0} setTeam={(f) => setTeam(0, f)} onImport={() => setImportFor(0)} />
        {one ? (
          <OpponentEditor name={st.teams[1].name} setName={(name) => setTeam(1, (t) => ({ ...t, name }))} />
        ) : (
          <TeamEditor st={st} side={1} setTeam={(f) => setTeam(1, f)} onImport={() => setImportFor(1)} />
        )}
      </div>

      <section className="st-rules" aria-label="比賽設定">
        <div className="st-rule">
          <span>賽制</span>
          <div className="st-seg" style={{ '--n': 2, '--i': st.periods === 4 ? 0 : 1 } as CSSProperties}>
            <button type="button" className={st.periods === 4 ? 'on' : ''} onClick={() => rules({ periods: 4 })}>四節</button>
            <button type="button" className={st.periods === 2 ? 'on' : ''} onClick={() => rules({ periods: 2 })}>上下半場</button>
          </div>
        </div>
        <div className="st-rule">
          <span>每{st.periods === 4 ? '節' : '半場'}</span>
          <div className="ts-count-step">
            <button type="button" onClick={() => rules({ periodMin: Math.max(1, st.periodMin - 1) })} disabled={st.periodMin <= 1} aria-label="少一分鐘">−</button>
            <b aria-live="polite">{st.periodMin}</b>
            <button type="button" onClick={() => rules({ periodMin: Math.min(30, st.periodMin + 1) })} disabled={st.periodMin >= 30} aria-label="多一分鐘">+</button>
            <span>分鐘</span>
          </div>
        </div>
        <div className="st-rule">
          <span>場上人數</span>
          <div className="st-seg" style={{ '--n': 3, '--i': Math.max(0, [3, 4, 5].indexOf(st.size)) } as CSSProperties}>
            {[3, 4, 5].map((n) => (
              <button key={n} type="button" className={st.size === n ? 'on' : ''} onClick={() => rules({ size: n })}>{n} 人</button>
            ))}
          </div>
        </div>
        <p className="st-rule-note">依 FIBA 規則：每節第 5 次團隊犯規起加罰、個人 5 犯離場；暫停上半場 2 次、下半場 3 次、延長賽每節 1 次。</p>
      </section>

      <div className="ts-actions st-start-wrap">
        <button type="button" className="ts-split" onClick={start}>開始記錄</button>
      </div>

      {importFor !== null && (
        <div className="sheet-backdrop" onClick={() => setImportFor(null)}>
          <div className="sheet ts-sheet" role="dialog" aria-modal="true" aria-labelledby="st-import-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="st-import-title">匯入球局 Hooper 到 {st.teams[importFor].name}</h2>
            <GamePicker onPick={importGame} />
            <button className="btn btn-ghost btn-block" onClick={() => setImportFor(null)}>取消</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** one-team mode: the opponent is only a name */
function OpponentEditor({ name, setName }: { name: string; setName: (n: string) => void }) {
  return (
    <section className="ts-team st-team" style={{ '--team': COLORS[1] } as CSSProperties}>
      <div className="ts-team-head st-team-head">
        <input
          className="st-team-name"
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 16))}
          onBlur={() => !name.trim() && setName('對手')}
          aria-label="對手隊名"
        />
        <span className="st-opp-tag">對手</span>
      </div>
      <p className="st-opp-body">對手不用輸入球員。比賽中只記對手的得分（+1／+2／+3）、團隊犯規和暫停，比分、各節比分、比分走勢和正負值都會照算。</p>
    </section>
  )
}

function TeamEditor({ st, side, setTeam, onImport }: { st: Saved; side: Side; setTeam: (f: (t: TeamS) => TeamS) => void; onImport: () => void }) {
  const { toast } = useUI()
  const team = st.teams[side]
  const [name, setName] = useState('')
  const [num, setNum] = useState('')

  const add = (e: FormEvent) => {
    e.preventDefault()
    const names = name.split(/[,，、;\n]+/).map((s) => s.trim()).filter(Boolean)
    if (!names.length) return
    const fresh = names.map((n, i) => ({ id: uid(), name: n.slice(0, 20), num: names.length === 1 ? num : i === 0 ? num : '' }))
    setTeam((t) => {
      const room = Math.max(0, st.size - t.starters.length)
      return { ...t, players: [...t.players, ...fresh], starters: [...t.starters, ...fresh.slice(0, room).map((p) => p.id)] }
    })
    setName('')
    setNum('')
  }
  const toggleStarter = (id: string) =>
    setTeam((t) => {
      if (t.starters.includes(id)) return { ...t, starters: t.starters.filter((x) => x !== id) }
      if (t.starters.length >= st.size) {
        toast(`先發最多 ${st.size} 人`)
        return t
      }
      return { ...t, starters: [...t.starters, id] }
    })

  return (
    <section className="ts-team st-team" style={{ '--team': COLORS[side] } as CSSProperties}>
      <div className="ts-team-head st-team-head">
        <input
          className="st-team-name"
          value={team.name}
          onChange={(e) => setTeam((t) => ({ ...t, name: e.target.value.slice(0, 16) }))}
          onBlur={() => !team.name.trim() && setTeam((t) => ({ ...t, name: `TEAM ${side ? 'B' : 'A'}` }))}
          aria-label="隊名"
        />
        <span className="ts-count">{team.players.length}<small> 人</small></span>
      </div>
      <div className="st-team-body">
        {team.players.length ? (
          <ul className="st-roster">
            {team.players.map((p) => {
              const starter = team.starters.includes(p.id)
              return (
                <li key={p.id}>
                  <input
                    className="st-num-input"
                    value={p.num}
                    onChange={(e) => setTeam((t) => ({ ...t, players: t.players.map((x) => (x.id === p.id ? { ...x, num: e.target.value.replace(/\D/g, '').slice(0, 2) } : x)) }))}
                    placeholder="#"
                    inputMode="numeric"
                    aria-label={`${p.name} 的背號`}
                  />
                  <PlayerFace p={p} size={28} />
                  <span className="st-roster-name ellipsis">{p.name}</span>
                  <button type="button" className={'st-starter' + (starter ? ' on' : '')} onClick={() => toggleStarter(p.id)} aria-pressed={starter}>先發</button>
                  <button type="button" className="st-remove" onClick={() => setTeam((t) => ({ ...t, players: t.players.filter((x) => x.id !== p.id), starters: t.starters.filter((x) => x !== p.id) }))} aria-label={`移除 ${p.name}`}>
                    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="ts-team-empty st-team-empty">輸入球員，或從球局匯入</p>
        )}
        <p className="st-starter-count">先發 {team.starters.length}/{st.size}</p>
        <form className="ts-add st-add" onSubmit={add}>
          <input className="st-num-input" value={num} onChange={(e) => setNum(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="#" inputMode="numeric" aria-label="背號" />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="輸入球員名字" aria-label="球員名字（可用逗號一次輸入多位）" maxLength={200} enterKeyHint="done" />
          <button type="submit" className="ts-add-btn" disabled={!name.trim()} aria-label="加入球員">
            <IconPlus width={22} height={22} strokeWidth={2.6} />
          </button>
        </form>
        <button type="button" className="ts-import" onClick={onImport}>
          <IconImport />
          匯入球局 Hooper
        </button>
      </div>
    </section>
  )
}

const IconPdf = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5M12 11v6M9.5 14.5 12 17l2.5-2.5" />
  </svg>
)
