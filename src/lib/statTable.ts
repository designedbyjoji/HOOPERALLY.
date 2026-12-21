/**
 * 紀錄台 (SCORER'S TABLE): the game, kept as one event log, and everything derived from it —
 * the box score, team totals, the lead over time. Shared by the page and its PDF report.
 */

export type Side = 0 | 1
export type Kind = '2m' | '2x' | '3m' | '3x' | 'fm' | 'fx' | 'or' | 'dr' | 'ast' | 'stl' | 'blk' | 'tov' | 'pf' | 'to' | 'sub' | 'end'
export type Tag = 'fb' | 'pt' | 'sc'

export interface P {
  id: string
  name: string
  num: string
  userId?: string
}
export interface TeamS {
  name: string
  players: P[]
  starters: string[]
}
export interface Ev {
  id: string
  team: Side
  k: Kind
  pid?: string
  /** game time in ms since tip-off, for minutes and the lead chart */
  t: number
  period: number
  /** ms left on the period clock when it happened */
  clock: number
  tags?: Tag[]
  /** 換人 */
  out?: string
  in?: string
}
export interface Saved {
  phase: 'setup' | 'live'
  teams: [TeamS, TeamS]
  periods: 2 | 4
  periodMin: number
  size: number
  period: number
  left: number
  endAt: number | null
  events: Ev[]
  /** when 開始記錄 was pressed: the report's date */
  startedAt?: number
  /** 終場 was confirmed (possibly with time still on the clock) */
  final?: boolean
  /**
   * 'one': only the first team's players are recorded; the opponent (teams[1]) is just a name,
   * its score (+1／+2／+3 with no player), team fouls and timeouts. Missing means 'both'.
   */
  mode?: 'both' | 'one'
}

export const KEY = 'hooperally.stattable'
export const OT_MIN = 5
export const FOUL_OUT = 5
/** from the 5th team foul in a period, every foul gives free throws (加罰) */
export const PENALTY = 5
export const COLORS = ['#168ae2', '#bb3232'] as const
export const isOne = (st: Pick<Saved, 'mode'>) => st.mode === 'one'
/** the teams whose players are recorded */
export const tracked = (st: Pick<Saved, 'mode'>): Side[] => (isOne(st) ? [0] : [0, 1])
export const blankTeam = (name: string): TeamS => ({ name, players: [], starters: [] })
export const DEFAULT: Saved = {
  phase: 'setup',
  teams: [blankTeam('TEAM A'), blankTeam('TEAM B')],
  periods: 4,
  periodMin: 10,
  size: 5,
  period: 1,
  left: 10 * 60_000,
  endAt: null,
  events: [],
}

export const KIND: Record<Kind, string> = {
  '2m': '兩分命中', '2x': '兩分未進', '3m': '三分命中', '3x': '三分未進', fm: '罰球命中', fx: '罰球未進',
  or: '進攻籃板', dr: '防守籃板', ast: '助攻', stl: '抄截', blk: '阻攻', tov: '失誤', pf: '犯規', to: '暫停', sub: '換人', end: '結束',
}
export const TAG: Record<Tag, string> = { fb: '快攻', pt: '禁區', sc: '二次進攻' }
export const POINTS: Partial<Record<Kind, number>> = { '2m': 2, '3m': 3, fm: 1 }

export function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
    if (raw && Array.isArray(raw.teams) && raw.teams.length === 2) {
      const s = { ...DEFAULT, ...raw }
      if (s.endAt !== null && s.endAt <= Date.now()) return { ...s, left: 0, endAt: null }
      return s
    }
  } catch {
    /* start fresh */
  }
  return DEFAULT
}

/* ---------- clock & periods ---------- */

export const plen = (st: Saved, p: number) => (p <= st.periods ? st.periodMin : OT_MIN) * 60_000
export const startOf = (st: Saved, p: number) => {
  let t = 0
  for (let q = 1; q < p; q++) t += plen(st, q)
  return t
}
export const leftAt = (st: Saved, now: number) => (st.endAt !== null ? Math.max(0, st.endAt - now) : st.left)
export const elapsedAt = (st: Saved, now: number) => startOf(st, st.period) + plen(st, st.period) - leftAt(st, now)

export function periodLabel(st: Pick<Saved, 'periods'>, p: number, long = false): string {
  if (p > st.periods) return long ? `延長賽 ${p - st.periods}` : `OT${p - st.periods > 1 ? p - st.periods : ''}`
  if (st.periods === 2) return long ? (p === 1 ? '上半場' : '下半場') : p === 1 ? '1H' : '2H'
  return long ? `第 ${p} 節` : `Q${p}`
}
/** extra periods count as the 4th for team fouls (FIBA) */
export const foulBlock = (st: Saved, p: number) => Math.min(p, st.periods)
/** timeouts: 2 in the first half, 3 in the second, 1 per overtime */
export const toBlock = (st: Saved, p: number) => (p > st.periods ? p : p <= st.periods / 2 ? 1 : 2)
export const toLimit = (st: Saved, p: number) => (p > st.periods ? 1 : p <= st.periods / 2 ? 2 : 3)

/* ---------- the box score, derived from the log ---------- */

export interface Line {
  ms: number
  pts: number
  m2: number; a2: number; m3: number; a3: number; fm: number; fa: number
  or: number; dr: number; ast: number; stl: number; blk: number; tov: number; pf: number
  pm: number
}
export const blankLine = (): Line => ({ ms: 0, pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, fm: 0, fa: 0, or: 0, dr: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, pm: 0 })
export const reb = (l: Line) => l.or + l.dr
export const fgm = (l: Line) => l.m2 + l.m3
export const fga = (l: Line) => l.a2 + l.a3
/** EFF = PTS + REB + AST + STL + BLK − missed FG − missed FT − TOV */
export const eff = (l: Line) => l.pts + reb(l) + l.ast + l.stl + l.blk - (fga(l) - fgm(l)) - (l.fa - l.fm) - l.tov
/** TS% = PTS ÷ (2 × (FGA + 0.44 × FTA)) */
export const ts = (l: Line) => {
  const d = 2 * (fga(l) + 0.44 * l.fa)
  return d ? l.pts / d : null
}
export const pct = (m: number, a: number) => (a ? `${Math.round((m / a) * 100)}%` : '—')
export const mins = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export interface TeamTotals {
  line: Line
  score: number
  byPeriod: number[]
  fb: number; pt: number; sc: number; bench: number
  maxLead: number
}
export interface TrendPt { t: number; a: number; b: number; period: number; clock: number }
export interface Box {
  lines: [Map<string, Line>, Map<string, Line>]
  teams: [TeamTotals, TeamTotals]
  on: [string[], string[]]
  trend: TrendPt[]
  leadChanges: number
  ties: number
  clockUsed: boolean
}

export function compute(st: Saved, now: number): Box {
  // one-team mode: the opponent's roster (left over from a two-team setup) is ignored
  const roster = (i: number) => (i === 1 && isOne(st) ? blankTeam('') : st.teams[i])
  const lines = [0, 1].map((i) => new Map(roster(i).players.map((p) => [p.id, blankLine()]))) as Box['lines']
  const on = [0, 1].map((i) => [...roster(i).starters]) as Box['on']
  const starters = [0, 1].map((i) => new Set(roster(i).starters))
  const teams = [0, 1].map(() => ({ line: blankLine(), score: 0, byPeriod: [] as number[], fb: 0, pt: 0, sc: 0, bench: 0, maxLead: 0 })) as Box['teams']
  const trend: TrendPt[] = [{ t: 0, a: 0, b: 0, period: 1, clock: plen(st, 1) }]
  let leadChanges = 0
  let ties = 0
  let leader = 0 // −1 / 0 / 1
  let lastT = 0
  const lineOf = (side: Side, pid?: string) => {
    if (!pid) return undefined
    let l = lines[side].get(pid)
    if (!l) lines[side].set(pid, (l = blankLine())) // a player removed later: keep the numbers
    return l
  }
  const flow = (to: number) => {
    if (to <= lastT) return
    for (const side of [0, 1] as Side[]) for (const id of on[side]) lineOf(side, id)!.ms += to - lastT
    lastT = to
  }

  for (const ev of st.events) {
    flow(ev.t)
    const side = ev.team
    const other = (1 - side) as Side
    if (ev.k === 'sub') {
      if (ev.out) on[side] = on[side].filter((id) => id !== ev.out)
      if (ev.in && !on[side].includes(ev.in)) on[side] = [...on[side], ev.in]
      continue
    }
    if (ev.k === 'to') continue
    // a period ended early: the time left on its clock was never played
    if (ev.k === 'end') {
      lastT = Math.max(lastT, startOf(st, ev.period + 1))
      continue
    }
    // no player: the opponent's points or fouls in one-team mode — they count for the team only
    const l = lineOf(side, ev.pid) ?? blankLine()
    if (!ev.pid && !POINTS[ev.k]) continue
    switch (ev.k) {
      case '2m': l.m2++; l.a2++; break
      case '2x': l.a2++; break
      case '3m': l.m3++; l.a3++; break
      case '3x': l.a3++; break
      case 'fm': l.fm++; l.fa++; break
      case 'fx': l.fa++; break
      case 'or': l.or++; break
      case 'dr': l.dr++; break
      case 'ast': l.ast++; break
      case 'stl': l.stl++; break
      case 'blk': l.blk++; break
      case 'tov': l.tov++; break
      case 'pf': l.pf++; break
    }
    const pts = POINTS[ev.k]
    if (!pts) continue
    l.pts += pts
    const tt = teams[side]
    tt.score += pts
    tt.byPeriod[ev.period - 1] = (tt.byPeriod[ev.period - 1] ?? 0) + pts
    for (const id of on[side]) lineOf(side, id)!.pm += pts
    for (const id of on[other]) lineOf(other, id)!.pm -= pts
    if (ev.k !== 'fm') {
      if (ev.tags?.includes('fb')) tt.fb += pts
      if (ev.tags?.includes('pt') && ev.k === '2m') tt.pt += pts
      if (ev.tags?.includes('sc')) tt.sc += pts
    }
    if (ev.pid && !starters[side].has(ev.pid)) tt.bench += pts
    const a = teams[0].score
    const b = teams[1].score
    trend.push({ t: Math.max(lastT, ev.t), a, b, period: ev.period, clock: ev.clock })
    teams[0].maxLead = Math.max(teams[0].maxLead, a - b)
    teams[1].maxLead = Math.max(teams[1].maxLead, b - a)
    const lead = Math.sign(a - b)
    if (lead === 0) ties++
    else if (leader !== 0 && lead !== leader) leadChanges++
    if (lead !== 0) leader = lead
  }
  flow(Math.max(lastT, elapsedAt(st, now)))

  for (const side of [0, 1] as Side[]) {
    const tl = teams[side].line
    for (const l of lines[side].values()) for (const k of Object.keys(tl) as (keyof Line)[]) if (k !== 'pm') tl[k] += l[k]
    tl.pm = teams[side].score - teams[1 - side].score
  }
  return { lines, teams, on, trend, leadChanges, ties, clockUsed: lastT > 0 }
}

/** 二次進攻 is preset when the team's latest possession started from its own offensive rebound */
export function secondChance(events: Ev[], side: Side): boolean {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (e.k === 'sub' || e.k === 'to') continue
    if (e.team === side && e.k === 'or') return true
    // misses, blocks, fouls and free throws keep the possession going
    if (e.team === side && (e.k === '2x' || e.k === '3x' || e.k === 'fx' || e.k === 'fm')) continue
    if (e.team !== side && (e.k === 'blk' || e.k === 'pf')) continue
    return false
  }
  return false
}

export const playerTag = (p?: P) => (p ? `${p.num ? `#${p.num} ` : ''}${p.name}` : '（已移除的球員）')

export function describe(st: Saved, e: Ev): string {
  const team = st.teams[e.team]
  const p = (id?: string) => playerTag(team.players.find((x) => x.id === id))
  if (e.k === 'end') return `${periodLabel(st, e.period, true)}結束`
  if (e.k === 'to') return `${team.name} 暫停`
  if (e.k === 'sub') {
    if (e.in && e.out) return `${team.name} 換人：${p(e.in)} 上、${p(e.out)} 下`
    return `${team.name} ${e.in ? `${p(e.in)} 上場` : `${p(e.out)} 下場`}`
  }
  const tags = e.tags?.length ? `（${e.tags.map((g) => TAG[g]).join('、')}）` : ''
  if (!e.pid) return `${team.name} ${KIND[e.k]}` // the opponent in one-team mode
  return `${team.name} ${p(e.pid)} ${KIND[e.k]}${tags}`
}


export const COLS: { h: string; title: string; v: (l: Line) => string | number }[] = [
  { h: '時間', title: '上場時間', v: (l) => mins(l.ms) },
  { h: '得分', title: '得分', v: (l) => l.pts },
  { h: '投籃', title: '投籃命中－出手', v: (l) => `${fgm(l)}-${fga(l)}` },
  { h: '兩分', title: '兩分球命中－出手', v: (l) => `${l.m2}-${l.a2}` },
  { h: '三分', title: '三分球命中－出手', v: (l) => `${l.m3}-${l.a3}` },
  { h: '罰球', title: '罰球命中－出手', v: (l) => `${l.fm}-${l.fa}` },
  { h: '進攻', title: '進攻籃板', v: (l) => l.or },
  { h: '防守', title: '防守籃板', v: (l) => l.dr },
  { h: '籃板', title: '總籃板', v: reb },
  { h: '助攻', title: '助攻', v: (l) => l.ast },
  { h: '抄截', title: '抄截', v: (l) => l.stl },
  { h: '阻攻', title: '阻攻', v: (l) => l.blk },
  { h: '失誤', title: '失誤', v: (l) => l.tov },
  { h: '犯規', title: '個人犯規', v: (l) => l.pf },
  { h: '+/-', title: '正負值', v: (l) => (l.pm > 0 ? `+${l.pm}` : l.pm) },
  { h: 'EFF', title: '效率值', v: eff },
  { h: 'TS%', title: '真實命中率', v: (l) => { const v = ts(l); return v === null ? '—' : `${Math.round(v * 100)}%` } },
]

/** `team`: a team-level number, known for the opponent in one-team mode too */
export interface CompareRow { label: string; v: [number, number]; text?: [string, string]; team?: boolean }

/** 團隊數據: both teams side by side */
export function compareRows(st: Saved, box: Box): CompareRow[] {
  const [a, b] = box.teams
  const fouls = (s: Side) => st.events.filter((e) => e.k === 'pf' && e.team === s && foulBlock(st, e.period) === foulBlock(st, st.period)).length
  const tos = (s: Side) => st.events.filter((e) => e.k === 'to' && e.team === s).length
  const rate = (m: number, at: number) => (at ? m / at : 0)
  return [
    { label: '投籃命中率', v: [rate(fgm(a.line), fga(a.line)), rate(fgm(b.line), fga(b.line))], text: [`${pct(fgm(a.line), fga(a.line))}（${fgm(a.line)}/${fga(a.line)}）`, `${pct(fgm(b.line), fga(b.line))}（${fgm(b.line)}/${fga(b.line)}）`] },
    { label: '三分命中率', v: [rate(a.line.m3, a.line.a3), rate(b.line.m3, b.line.a3)], text: [`${pct(a.line.m3, a.line.a3)}（${a.line.m3}/${a.line.a3}）`, `${pct(b.line.m3, b.line.a3)}（${b.line.m3}/${b.line.a3}）`] },
    { label: '罰球命中率', v: [rate(a.line.fm, a.line.fa), rate(b.line.fm, b.line.fa)], text: [`${pct(a.line.fm, a.line.fa)}（${a.line.fm}/${a.line.fa}）`, `${pct(b.line.fm, b.line.fa)}（${b.line.fm}/${b.line.fa}）`] },
    { label: '籃板（進攻）', v: [reb(a.line), reb(b.line)], text: [`${reb(a.line)}（${a.line.or}）`, `${reb(b.line)}（${b.line.or}）`] },
    { label: '助攻', v: [a.line.ast, b.line.ast] },
    { label: '抄截', v: [a.line.stl, b.line.stl] },
    { label: '阻攻', v: [a.line.blk, b.line.blk] },
    { label: '失誤', v: [a.line.tov, b.line.tov] },
    { label: '快攻得分', v: [a.fb, b.fb] },
    { label: '禁區得分', v: [a.pt, b.pt] },
    { label: '二次進攻得分', v: [a.sc, b.sc] },
    { label: '板凳得分', v: [a.bench, b.bench] },
    { label: '最大領先', v: [a.maxLead, b.maxLead], team: true },
    { label: `團隊犯規（${periodLabel(st, foulBlock(st, st.period))}）`, v: [fouls(0), fouls(1)], team: true },
    { label: '暫停（全場）', v: [tos(0), tos(1)], team: true },
  ]
}

/** 終場: confirmed by the scorer, or the last period ran out with a winner */
export const isOver = (st: Saved, box: Box, now: number) =>
  !!st.final || (st.period >= st.periods && leftAt(st, now) === 0 && box.teams[0].score !== box.teams[1].score)
