import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import { DEFAULT_BUG, PANEL_PAD, bugSize, clockLeft, nextPeriod, paintPanel, pause, resetShot, shotLeft, toggleClock, type Bug, type Side } from '../lib/scorebug'
import type { CardAssets, CardData } from '../lib/playerCard'
import { Court } from './Clipboard'
import courtImg from '../assets/court.webp'
import wordmarkSvg from '../assets/HOOPERALLY..svg'
import dbjSvg from '../assets/DBJ.svg'

/*
 * The moving previews of the 場邊工具 (About page and the /tools pages): 計分板, 戰術板, 分隊器, 紀錄台,
 * 賽事錄影 and 球員卡生成器: each plays a short
 * made-up session of the tool, only while it is on screen, and stands still with reduced motion.
 */

/** true while `ref` is at least `threshold` on screen (never with reduced motion: the previews stay still) */
function useOnScreen(ref: RefObject<Element | null>, threshold = 0.35) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { threshold })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, threshold])
  return on
}

/** calls `fn` after a random wait in [min, max] ms, again and again, while `on` */
function useRandomBeat(on: boolean, min: number, max: number, fn: () => void) {
  const latest = useRef(fn)
  latest.current = fn
  useEffect(() => {
    if (!on) return
    let id = 0
    const next = () => {
      id = window.setTimeout(() => {
        latest.current()
        next()
      }, min + Math.random() * (max - min))
    }
    next()
    return () => clearTimeout(id)
  }, [on, min, max])
}

function shuffled<T>(list: T[]): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/* ---------- 計分板 ---------- */

/** Points a basket is worth in the demo: mostly twos, now and then a three or a free throw. */
const DEMO_POINTS = [2, 2, 2, 3, 1]
const CLOCK_START = 15 * 60
/** the demo starts a new game once a team gets here, so the scores stay two digits */
const GAME_TO = 60
const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

/** 計分板 preview: once in view the clock runs and the two teams take turns scoring. */
export function MiniScoreboard() {
  const ref = useRef<HTMLAnchorElement>(null)
  const [running, setRunning] = useState(false)
  const [left, setLeft] = useState(CLOCK_START)
  const [score, setScore] = useState({ away: 0, home: 0 })
  const [bump, setBump] = useState({ away: 0, home: 0 })

  // run only while on screen (and not at all with reduced motion)
  useEffect(() => {
    const el = ref.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let start = 0
    const io = new IntersectionObserver(([e]) => {
      clearTimeout(start)
      if (e.isIntersecting) start = window.setTimeout(() => setRunning(true), 700) // a beat, then "press play"
      else setRunning(false)
    }, { threshold: 0.4 })
    io.observe(el)
    return () => {
      clearTimeout(start)
      io.disconnect()
    }
  }, [])

  // the clock; at 0:00 the game starts over
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      setLeft((l) => {
        if (l > 1) return l - 1
        setScore({ away: 0, home: 0 })
        return CLOCK_START
      })
    }, 1000)
    return () => clearInterval(id)
  }, [running])

  // baskets, alternating sides
  useEffect(() => {
    if (!running) return
    let team: 'away' | 'home' = Math.random() < 0.5 ? 'away' : 'home'
    let id = 0
    const next = () => {
      id = window.setTimeout(() => {
        const t = team
        const pts = DEMO_POINTS[Math.floor(Math.random() * DEMO_POINTS.length)]
        setScore((s) => (s.away >= GAME_TO || s.home >= GAME_TO ? { away: 0, home: 0 } : { ...s, [t]: s[t] + pts }))
        setBump((b) => ({ ...b, [t]: b[t] + 1 }))
        team = t === 'away' ? 'home' : 'away'
        next()
      }, 1600 + Math.random() * 1600)
    }
    next()
    return () => clearTimeout(id)
  }, [running])

  return (
    <Link ref={ref} to="/scoreboard" className="bento-art art-sb" aria-label="計分板">
      <span className="msb-team away" aria-hidden>AWAY</span>
      <span className="msb-pill" aria-hidden>
        {(['away', 'home'] as const).map((t) => (
          <span key={t} className="msb-score">
            <b key={bump[t]} className={bump[t] ? 'bump' : undefined}>{score[t]}</b>
          </span>
        ))}
        <span className="msb-clock">
          <span className="msb-time">{clock(left)}</span>
          <svg viewBox="0 0 56 56">
            <circle cx="28" cy="28" r="28" fill="currentColor" />
            {running ? (
              <>
                <rect x="19.5" y="17.5" width="6" height="21" rx="1.5" fill="#fff" />
                <rect x="30.5" y="17.5" width="6" height="21" rx="1.5" fill="#fff" />
              </>
            ) : (
              <path d="M22 17.5v21l17-10.5z" fill="#fff" />
            )}
          </svg>
        </span>
      </span>
      <span className="msb-team home" aria-hidden>HOME</span>
    </Link>
  )
}

/* ---------- 戰術板 ---------- */

/* the five T1 pieces on the 戰術板 preview, as % of the court */
const PIECES = [
  { n: 1, x: 25, y: 15 },
  { n: 2, x: 9, y: 34 },
  { n: 5, x: 21, y: 50 },
  { n: 4, x: 12, y: 73 },
  { n: 3, x: 22, y: 89 },
]

/** 戰術板 preview: the court of /clipboard, the T1 pieces dropping into place once it is in view. */
export function MiniClipboard() {
  const ref = useRef<HTMLAnchorElement>(null)
  const on = useOnScreen(ref)
  return (
    <Link ref={ref} to="/clipboard" className={'bento-art art-cb' + (on ? ' live' : '')} aria-label="戰術板">
      <span className="mcb-court" aria-hidden>
        <Court wide />
        <span className="mcb-logo">
          HOOPER.
          <br />
          RALLY.
        </span>
        {PIECES.map((p, i) => (
          <span key={p.n} className="mcb-piece" style={{ left: `${p.x}%`, top: `${p.y}%`, '--i': i } as CSSProperties}>
            {p.n}
          </span>
        ))}
      </span>
    </Link>
  )
}

/* ---------- 分隊器 ---------- */

const TS_NAMES = ['阿傑', '小明', 'Kevin', '大頭', '阿哲', 'Leo', '小胖', '志豪']
const TS_COLORS = ['#3f89dc', '#b13f3b']

/** 分隊器 preview: eight names, split again and again into TEAM A and TEAM B. */
export function MiniTeamSplit() {
  const ref = useRef<HTMLAnchorElement>(null)
  const on = useOnScreen(ref)
  // order[slot] = the name's index; slots 0–3 are TEAM A, 4–7 TEAM B
  const [order, setOrder] = useState(() => TS_NAMES.map((_, i) => i))
  const [round, setRound] = useState(0)
  useRandomBeat(on, 2600, 3400, () => {
    setOrder((o) => {
      let next = shuffled(o)
      // make sure someone actually changes sides
      while (next.slice(0, 4).sort().join() === o.slice(0, 4).sort().join()) next = shuffled(o)
      return next
    })
    setRound((r) => r + 1)
  })
  const slotOf = (name: number) => order.indexOf(name)

  return (
    <Link ref={ref} to="/teams" className="bento-art art-ts" aria-label="分隊器">
      <span className="mts" aria-hidden>
        {TS_COLORS.map((c, t) => (
          <span key={t} className="mts-team" style={{ '--col': t, '--team': c } as CSSProperties}>
            <span className="mts-head">
              TEAM {t ? 'B' : 'A'}
              <small>4 人</small>
            </span>
          </span>
        ))}
        <span key={round} className={'mts-vs' + (round ? ' spin' : '')}>VS</span>
        {TS_NAMES.map((n, i) => {
          const s = slotOf(i)
          const t = s < 4 ? 0 : 1
          return (
            <span
              key={n}
              className="mts-chip"
              style={{ '--col': t, '--row': s % 4, '--team': TS_COLORS[t], '--d': `${(s % 4) * 50 + t * 25}ms` } as CSSProperties}
            >
              <span className="mts-face">{[...n][0]}</span>
              {n}
            </span>
          )
        })}
      </span>
    </Link>
  )
}

/* ---------- 紀錄台 ---------- */

interface StRow { num: string; name: string; side: 0 | 1; pts: number; reb: number; ast: number }
const ST_START: StRow[] = [
  { num: '23', name: 'George', side: 0, pts: 0, reb: 0, ast: 0 },
  { num: '7', name: '阿傑', side: 0, pts: 0, reb: 0, ast: 0 },
  { num: '11', name: 'Kevin', side: 1, pts: 0, reb: 0, ast: 0 },
  { num: '30', name: '大頭', side: 1, pts: 0, reb: 0, ast: 0 },
]
type StKey = 'pts' | 'reb' | 'ast'
/** what the demo's plays are, and how often: mostly twos, then boards, assists, threes */
const ST_PLAYS: { key: StKey; add: number; say: string }[] = [
  { key: 'pts', add: 2, say: '兩分球命中' },
  { key: 'pts', add: 2, say: '上籃得分' },
  { key: 'pts', add: 3, say: '三分球命中' },
  { key: 'pts', add: 1, say: '罰球命中' },
  { key: 'reb', add: 1, say: '搶下籃板' },
  { key: 'reb', add: 1, say: '進攻籃板' },
  { key: 'ast', add: 1, say: '助攻' },
  { key: 'ast', add: 1, say: '妙傳助攻' },
]
const ST_COLORS = ['#3f89dc', '#b13f3b']

/** 紀錄台 preview: a live box score; each play lights up its cell and shows in the play-by-play. */
export function MiniStatTable() {
  const ref = useRef<HTMLAnchorElement>(null)
  const on = useOnScreen(ref)
  const [rows, setRows] = useState(ST_START)
  const [last, setLast] = useState<{ row: number; key: StKey; text: string; n: number } | null>(null)
  useRandomBeat(on, 1300, 2200, () => {
    const play = ST_PLAYS[Math.floor(Math.random() * ST_PLAYS.length)]
    const row = Math.floor(Math.random() * ST_START.length)
    setRows((rs) => {
      // a fresh game once someone has a big night
      const base = rs.some((r) => r.pts >= 30) ? ST_START : rs
      return base.map((r, i) => (i === row ? { ...r, [play.key]: r[play.key] + play.add } : r))
    })
    const r = ST_START[row]
    setLast((l) => ({ row, key: play.key, text: `#${r.num} ${r.name} ${play.say}`, n: (l?.n ?? 0) + 1 }))
  })
  const score = [0, 1].map((s) => rows.filter((r) => r.side === s).reduce((a, r) => a + r.pts, 0))

  return (
    <Link ref={ref} to="/stats" className="bento-art art-st" aria-label="紀錄台">
      <span className="mst" aria-hidden>
        <span className="mst-board">
          <b style={{ color: ST_COLORS[0] }}>BLUE</b>
          <span key={'a' + score[0]} className="mst-score bump">{score[0]}</span>
          <span className="mst-q">Q2</span>
          <span key={'b' + score[1]} className="mst-score bump">{score[1]}</span>
          <b style={{ color: ST_COLORS[1] }}>RED</b>
        </span>
        <span className="mst-table">
          <span className="mst-tr mst-th">
            <span>球員</span>
            <span>PTS</span>
            <span>REB</span>
            <span>AST</span>
          </span>
          {rows.map((r, i) => (
            <span key={r.num} className={'mst-tr' + (last?.row === i ? ' hot' : '')}>
              <span className="mst-p">
                <span className="mst-num" style={{ background: ST_COLORS[r.side] }}>{r.num}</span>
                {r.name}
              </span>
              {(['pts', 'reb', 'ast'] as const).map((k) => (
                <span key={k + (last?.row === i && last.key === k ? last.n : '')} className={last?.row === i && last.key === k ? 'flash' : undefined}>
                  {r[k]}
                </span>
              ))}
            </span>
          ))}
        </span>
        <span key={last?.n ?? 0} className="mst-last">{last?.text ?? '點球員，再點動作，一鍵記錄'}</span>
      </span>
    </Link>
  )
}

/* ---------- 賽事錄影 ---------- */

const GC_START: Bug = {
  ...DEFAULT_BUG,
  game: 'FRIDAY NIGHT',
  away: 'BLUE',
  home: 'RED',
  minutes: 10,
  left: 7 * 60_000 + 42_000,
  shotAnchor: 7 * 60_000 + 42_000,
  period: 1,
  score: { away: 31, home: 28 },
  used: { away: 1, home: 0 },
}
const GC_SIZE = bugSize(GC_START)
const GC_POINTS = [2, 2, 3, 2, 1]

/** 賽事錄影 preview: the court through the camera, REC running, and the real SCOREBUG scored live. */
export function MiniGameCam() {
  const ref = useRef<HTMLAnchorElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const on = useOnScreen(ref, 0.3)
  const bug = useRef<Bug>(GC_START)
  const [rec, setRec] = useState(0)

  // the clock runs while on screen; the scorebug is painted a few times a second (only when it changes)
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const paint = () => paintPanel(c, bug.current, Date.now())
    document.fonts?.load('40px "Dela Gothic One"').then(paint, paint)
    paint()
    if (!on) return
    bug.current = toggleClock(bug.current, Date.now())
    const id = window.setInterval(() => {
      const t = Date.now()
      let b = bug.current
      const left = clockLeft(b, t)
      if (left <= 0) b = toggleClock(nextPeriod(b), t)
      else if (shotLeft(b, left) === 0) b = resetShot(b, t)
      bug.current = b
      paint()
    }, 200)
    const recId = window.setInterval(() => setRec((s) => s + 1), 1000)
    return () => {
      clearInterval(id)
      clearInterval(recId)
      bug.current = pause(bug.current, Date.now())
    }
  }, [on])

  useRandomBeat(on, 2200, 3600, () => {
    const t = Date.now()
    const b = bug.current
    const side: Side = Math.random() < 0.5 ? 'away' : 'home'
    const pts = GC_POINTS[Math.floor(Math.random() * GC_POINTS.length)]
    const score = b.score.away > 95 || b.score.home > 95 ? { away: 0, home: 0 } : { ...b.score, [side]: b.score[side] + pts }
    bug.current = resetShot({ ...b, score }, t)
    if (canvas.current) paintPanel(canvas.current, bug.current, t)
  })

  const w = GC_SIZE.w + PANEL_PAD * 2
  const h = GC_SIZE.h + PANEL_PAD * 2
  return (
    <Link ref={ref} to="/gamecam" className={'bento-art art-gc' + (on ? ' live' : '')} aria-label="賽事錄影">
      <span className="mgc" aria-hidden>
        <img className="mgc-court" src={courtImg} alt="" />
        <span className="mgc-rec">
          <i />
          REC {String(Math.floor(rec / 60)).padStart(2, '0')}:{String(rec % 60).padStart(2, '0')}
        </span>
        <span className="mgc-brand">
          <img src={wordmarkSvg} alt="" />
          <span />
          <img src={dbjSvg} alt="" />
        </span>
        <canvas ref={canvas} className="mgc-bug" width={w * 2} height={h * 2} style={{ aspectRatio: `${w} / ${h}` }} />
      </span>
    </Link>
  )
}

/* ---------- 球員卡生成器 ---------- */

/** 球員卡生成器 preview: the sample card turning front to back, in a new team colour each time round. */
export function MiniCardMaker() {
  const ref = useRef<HTMLAnchorElement>(null)
  const front = useRef<HTMLCanvasElement>(null)
  const back = useRef<HTMLCanvasElement>(null)
  const on = useOnScreen(ref, 0.3)
  const [lib, setLib] = useState<{ mod: typeof import('../lib/playerCard'); assets: CardAssets } | null>(null)
  // step n: the card shows its back on odd steps; it shows colour set ⌊n/2⌋, so each set gets both sides
  const [n, setN] = useState(0)
  const flipped = n % 2 === 1

  // the card's drawing (and its pictures) only once the preview is near
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let live = true
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      import('../lib/playerCard').then(async (mod) => {
        const assets = await mod.loadAssets(mod.SAMPLE)
        await mod.loadCardFonts(mod.SAMPLE).catch(() => {})
        if (live) setLib({ mod, assets })
      })
    }, { rootMargin: '400px 0px' })
    io.observe(el)
    return () => {
      live = false
      io.disconnect()
    }
  }, [])

  useRandomBeat(on && !!lib, 3200, 3200, () => setN((x) => x + 1))

  // the front is ⌈n/2⌉ (the next set while it faces away), the back ⌊n/2⌋; the side turning away is
  // repainted only once it is past edge-on
  useEffect(() => {
    if (!lib) return
    const { mod, assets } = lib
    const card = (i: number): CardData => ({ ...mod.SAMPLE, colors: mod.COLOR_PRESETS[i % mod.COLOR_PRESETS.length].colors })
    const paint = (side: 'front' | 'back') => {
      const c = side === 'front' ? front.current : back.current
      if (c) mod.renderSide(c, side, card(side === 'front' ? Math.ceil(n / 2) : Math.floor(n / 2)), assets, 0.8)
    }
    const hidden = flipped ? 'front' : 'back'
    paint(flipped ? 'back' : 'front')
    if (n === 0) {
      paint(hidden)
      return
    }
    const id = window.setTimeout(() => paint(hidden), 700)
    return () => clearTimeout(id)
  }, [lib, n, flipped])

  const preset = lib?.mod.COLOR_PRESETS[Math.floor(n / 2) % lib.mod.COLOR_PRESETS.length]
  return (
    <Link ref={ref} to="/card" className="art-cm" aria-label="球員卡生成器">
      <span className={'mcm-card' + (flipped ? ' flipped' : '') + (lib ? '' : ' loading')} aria-hidden>
        <canvas ref={front} className="mcm-side" width={400} height={560} />
        <canvas ref={back} className="mcm-side mcm-back" width={400} height={560} />
      </span>
      <span className="mcm-tag" aria-hidden>
        <i style={{ background: preset?.colors[0] ?? '#641919', borderColor: preset?.colors[1] ?? '#f2ae3d' }} />
        {preset?.name ?? 'HOOPERALLY.'} · {flipped ? '反面' : '正面'}
      </span>
    </Link>
  )
}
