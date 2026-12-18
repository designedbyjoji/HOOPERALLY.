import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import { rememberReturn } from '../lib/returnTo'
import { gamesOf, userOf } from '../lib/selectors'
import { formatDotDate, gameStart, isPast, uid } from '../lib/utils'
import { Avatar, useLightChrome, useUI } from '../components/ui'
import { IconBack, IconPlus } from '../components/Icons'
import type { Game } from '../types'

/**
 * 分隊器 (SPLIT-UP): a 球局名單 of names — typed in, or imported from a game's 已加入 Hooper —
 * split at random into 2–8 teams (Team A, Team B, …). Tap a player to move them: with two teams straight to
 * the other one, with more a sheet asks which team.
 * The 球局名單 pill opens the list in a sheet. Everything is kept in localStorage.
 */

export interface Player {
  id: string
  name: string
  /** set for a Hooper imported from a game: shows their photo */
  userId?: string
}

interface Saved {
  roster: Player[]
  /** how many teams to split into */
  count: number
  /** player ids per team; empty until the first split */
  teams: string[][]
}

const KEY = 'hooperally.teamsplit'
const MIN_TEAMS = 2
const MAX_TEAMS = 8
const EMPTY: Saved = { roster: [], count: 2, teams: [] }
/** Team A blue and Team B red as before, then six more that read apart from them */
const TEAM_COLORS = ['#3f89dc', '#b13f3b', '#d99a1e', '#2f8f5b', '#7a4fd0', '#1f9aa6', '#e2702b', '#c94f8e']
const teamLabel = (i: number) => `TEAM ${String.fromCharCode(65 + i)}`

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as (Partial<Saved> & { a?: string[]; b?: string[] }) | null
    if (s && Array.isArray(s.roster)) {
      // saved before more than two teams: { a, b }
      const teams = Array.isArray(s.teams) ? s.teams : s.a || s.b ? [s.a ?? [], s.b ?? []] : []
      const count = Math.min(MAX_TEAMS, Math.max(MIN_TEAMS, s.count ?? (teams.length || 2)))
      return { roster: s.roster, count, teams: teams.length === count ? teams : [] }
    }
  } catch {
    /* start fresh */
  }
  return EMPTY
}

/** Fisher–Yates with crypto randomness */
function shuffle<T>(list: T[]): T[] {
  const out = [...list]
  const r = new Uint32Array(out.length)
  crypto.getRandomValues(r)
  for (let i = out.length - 1; i > 0; i--) {
    const j = r[i] % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** "小明, 阿傑、Kevin\n大頭" → four names */
const splitNames = (text: string) =>
  text
    .split(/[,，、;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)

export function TeamSplit() {
  useLightChrome()
  const nav = useNavigate()
  const { toast } = useUI()
  const [st, setSt] = useState<Saved>(load)
  const [rosterOpen, setRosterOpen] = useState(false)
  // a player tapped when there are more than two teams: pick where they go
  const [moving, setMoving] = useState<{ p: Player; from: number } | null>(null)
  // bumped on every split so the teams replay their deal-in animation
  const [round, setRound] = useState(0)

  useEffect(() => localStorage.setItem(KEY, JSON.stringify(st)), [st])

  const byId = useMemo(() => new Map(st.roster.map((p) => [p.id, p])), [st.roster])
  const hasTeams = st.teams.some((t) => t.length > 0)
  const teams = Array.from({ length: st.count }, (_, i) => (st.teams[i] ?? []).map((id) => byId.get(id)).filter((p): p is Player => !!p))
  const duo = st.count === 2

  /** a different number of teams: the old split no longer fits, so it is cleared */
  const setCount = (n: number) => {
    const count = Math.min(MAX_TEAMS, Math.max(MIN_TEAMS, n))
    if (count !== st.count) setSt((s) => ({ ...s, count, teams: [] }))
  }

  const split = () => {
    if (st.roster.length < st.count) {
      toast(`分成 ${st.count} 隊至少要有 ${st.count} 位球員`)
      setRosterOpen(true)
      return
    }
    const ids = shuffle(st.roster.map((p) => p.id))
    // deal round the teams in a shuffled order, so the extra players land on random teams
    const order = shuffle(Array.from({ length: st.count }, (_, i) => i))
    const next: string[][] = Array.from({ length: st.count }, () => [])
    ids.forEach((id, i) => next[order[i % st.count]].push(id))
    setSt((s) => ({ ...s, teams: next }))
    setRound((r) => r + 1)
    navigator.vibrate?.([20, 40, 20])
  }

  const moveTo = (id: string, from: number, to: number) => {
    setMoving(null)
    if (from === to) return
    setSt((s) => ({ ...s, teams: s.teams.map((t, i) => (i === from ? t.filter((x) => x !== id) : i === to ? [...t, id] : t)) }))
    navigator.vibrate?.(12)
  }
  const tap = (p: Player, from: number) => (duo ? moveTo(p.id, from, 1 - from) : setMoving({ p, from }))

  const copy = async () => {
    const lines = teams.flatMap((t, i) => [`${teamLabel(i)}（${t.length}）`, t.map((p) => p.name).join('、'), ''])
    try {
      await navigator.clipboard.writeText([...lines, '— HOOPERALLY. 分隊器'].join('\n'))
      toast('已複製分隊結果')
    } catch {
      toast('無法複製，請手動截圖')
    }
  }

  const card = (i: number) => {
    const t = teams[i]
    return (
      <div key={i} className={'ts-team' + (duo && i === 1 ? ' ts-right' : '')} style={{ '--team': TEAM_COLORS[i] } as CSSProperties}>
        <div className="ts-team-head">
          <h2>{teamLabel(i)}</h2>
          <span className="ts-count">{t.length}<small> 人</small></span>
        </div>
        {t.length ? (
          <ul className="ts-members" key={round}>
            {t.map((p, j) => (
              <li key={p.id} style={{ '--i': j } as CSSProperties}>
                <button
                  type="button"
                  className="ts-member"
                  onClick={() => tap(p, i)}
                  aria-label={duo ? `${p.name}，點一下換到 ${teamLabel(1 - i)}` : `${p.name}，點一下選擇要換到哪一隊`}
                >
                  <PlayerFace p={p} size={32} />
                  <span className="ts-name">{p.name}</span>
                  <span className="ts-swap" aria-hidden>{duo ? (i === 0 ? '→' : '←') : '⇄'}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ts-team-empty">
            {hasTeams ? '沒有球員' : st.roster.length < st.count ? '請先在「球局名單」加入參賽球員' : '按「隨機分隊」'}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="ts-page">
      <header className="gmap-head light ts-head">
        <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">TEAM SPLIT</span>
          <span className="gmap-sub">分隊器</span>
        </h1>
        {hasTeams && <button type="button" className="ts-copy" onClick={copy}>複製</button>}
      </header>

      <div className="ts-body">
        <div className="ts-top">
          <button type="button" className="ts-roster-pill" onClick={() => setRosterOpen(true)}>
            球局名單
            {st.roster.length > 0 && <span className="ts-pill-count">{st.roster.length}</span>}
          </button>
          {/* phone: 隨機分隊 sits next to 球局名單; wider screens have it under the teams */}
          <button type="button" className="ts-roster-pill ts-split-pill phone-only" onClick={split}>
            <IconShuffle />
            {hasTeams ? '重新分隊' : '隨機分隊'}
          </button>
        </div>

        <div className="ts-count-step" role="group" aria-label="隊數">
          <span>分成</span>
          <button type="button" onClick={() => setCount(st.count - 1)} disabled={st.count <= MIN_TEAMS} aria-label="少一隊">−</button>
          <b aria-live="polite">{st.count}</b>
          <button type="button" onClick={() => setCount(st.count + 1)} disabled={st.count >= MAX_TEAMS} aria-label="多一隊">+</button>
          <span>隊</span>
        </div>

        <section className={'ts-teams' + (duo ? ' duo' : ' multi')} aria-label="分隊結果">
          {duo ? (
            <>
              {card(0)}
              <div className="ts-divider phone-only" aria-hidden><span>HOOPERALLY.</span></div>
              {card(1)}
              <span className="ts-vs" aria-hidden>VS</span>
            </>
          ) : (
            teams.map((_, i) => card(i))
          )}
        </section>

        <div className="ts-actions wide-only">
          <button type="button" className="ts-split" onClick={split}>
            <IconShuffle />
            {hasTeams ? '重新分隊' : '隨機分隊'}
          </button>
        </div>
      </div>

      {rosterOpen && <RosterSheet st={st} setSt={setSt} onClose={() => setRosterOpen(false)} />}

      {moving && (
        <div className="sheet-backdrop" onClick={() => setMoving(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="ts-move-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="ts-move-title" className="ellipsis">把 {moving.p.name} 換到…</h2>
            <div className="ts-move-list">
              {teams.map((t, i) => (
                <button
                  key={i}
                  type="button"
                  className="ts-move-team"
                  style={{ '--team': TEAM_COLORS[i] } as CSSProperties}
                  onClick={() => moveTo(moving.p.id, moving.from, i)}
                  disabled={i === moving.from}
                >
                  <b>{teamLabel(i)}</b>
                  <span>{i === moving.from ? '目前' : `${t.length} 人`}</span>
                </button>
              ))}
            </div>
            <button className="btn btn-ghost btn-block" onClick={() => setMoving(null)}>取消</button>
          </div>
        </div>
      )}
    </div>
  )
}

export function PlayerFace({ p, size }: { p: Player; size: number }) {
  const { db } = useStore()
  const u = p.userId ? userOf(db, p.userId) : undefined
  if (u) return <Avatar user={u} size={size} />
  return (
    <span className="ts-face" style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden>
      {[...p.name][0]}
    </span>
  )
}

/** 球局名單: type names, import a game's Hooper, remove players. */
function RosterSheet({ st, setSt, onClose }: { st: Saved; setSt: (f: (s: Saved) => Saved) => void; onClose: () => void }) {
  const { db, me } = useStore()
  const nav = useNavigate()
  const { toast, confirm } = useUI()
  const [name, setName] = useState('')
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (importing ? setImporting(false) : onClose())
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [importing, onClose])

  /** adds players whose name (or Hooper) isn't on the list yet; returns how many were added */
  const addPlayers = (players: Omit<Player, 'id'>[]) => {
    const names = new Set(st.roster.map((p) => p.name))
    const users = new Set(st.roster.map((p) => p.userId).filter(Boolean))
    const fresh: Player[] = []
    for (const p of players) {
      if (names.has(p.name) || (p.userId && users.has(p.userId))) continue
      names.add(p.name)
      if (p.userId) users.add(p.userId)
      fresh.push({ ...p, id: uid() })
    }
    if (fresh.length) setSt((s) => ({ ...s, roster: [...s.roster, ...fresh] }))
    return fresh.length
  }

  const submitName = (e: FormEvent) => {
    e.preventDefault()
    const names = splitNames(name)
    if (!names.length) return
    const added = addPlayers(names.map((n) => ({ name: n.slice(0, 20) })))
    if (added < names.length) toast(added ? `已加入 ${added} 位，重複的名字略過` : '名單裡已經有這位了')
    setName('')
  }

  const teamOf = (id: string) => st.teams.findIndex((t) => t.includes(id))

  const remove = (id: string) =>
    setSt((s) => ({ ...s, roster: s.roster.filter((p) => p.id !== id), teams: s.teams.map((t) => t.filter((x) => x !== id)) }))

  const clearAll = async () => {
    if (await confirm({ title: '清空球局名單？', message: '名單和分隊結果都會清除。', confirmText: '清空', danger: true })) setSt((s) => ({ ...EMPTY, count: s.count }))
  }

  /** 匯入球局名單 reads the user's own games; a guest (分隊器 is open to them) is asked to sign in, then comes back here */
  const startImport = async () => {
    if (me) return setImporting(true)
    if (await confirm({ title: '登入後就能匯入球局名單', message: '登入 HOOPERALLY. 球聚後，可以直接把球局裡已加入的球友帶進名單，連大頭貼一起顯示。目前的名單會保留。', confirmText: '登入' })) {
      rememberReturn('/teams')
      nav('/login')
    }
  }

  const importGame = (g: Game) => {
    setImporting(false)
    const players = g.playerIds
      .map((id) => userOf(db, id))
      .filter((u) => !!u)
      .map((u) => ({ name: u.displayName, userId: u.id }))
    const added = addPlayers(players)
    toast(added ? `已匯入 ${added} 位 Hooper` : '這場球局的 Hooper 都已在名單裡')
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet ts-sheet" role="dialog" aria-modal="true" aria-labelledby="ts-sheet-title" onClick={(e) => e.stopPropagation()}>
        {importing ? (
          <>
            <h2 id="ts-sheet-title">匯入球局 Hooper</h2>
            <GamePicker onPick={importGame} />
            <button className="btn btn-ghost btn-block" onClick={() => setImporting(false)}>返回名單</button>
          </>
        ) : (
          <>
            <div className="ts-sheet-head">
              <h2 id="ts-sheet-title">球局名單<b>{st.roster.length}</b></h2>
              {st.roster.length > 0 && <button type="button" className="ts-clear" onClick={clearAll}>清空</button>}
            </div>

            <form className="ts-add" onSubmit={submitName}>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="輸入隊友名稱"
                aria-label="隊友名稱（可用逗號一次輸入多位）"
                enterKeyHint="done"
                maxLength={200}
              />
              <button type="submit" className="ts-add-btn" disabled={!name.trim()} aria-label="加入名單">
                <IconPlus width={22} height={22} strokeWidth={2.6} />
              </button>
            </form>

            <button type="button" className="ts-import" onClick={startImport}>
              <IconImport />
              匯入球局名單
            </button>

            {st.roster.length > 0 ? (
              <ul className="ts-chips">
                {st.roster.map((p) => (
                  <li key={p.id} className="ts-chip" style={teamOf(p.id) >= 0 ? { borderColor: TEAM_COLORS[teamOf(p.id)] } : undefined}>
                    <PlayerFace p={p} size={24} />
                    <span>{p.name}</span>
                    <button type="button" onClick={() => remove(p.id)} aria-label={`從名單移除 ${p.name}`}>
                      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ts-empty">請輸入球員名字，或從你的球局匯入。</p>
            )}

            <button className="btn btn-primary btn-block" onClick={onClose}>完成</button>
          </>
        )}
      </div>
    </div>
  )
}

/** The player's games: upcoming first (soonest first), then past ones (latest first). */
export function GamePicker({ onPick }: { onPick: (g: Game) => void }) {
  const { db } = useStore()
  const me = useMe()
  const games = useMemo(() => {
    const mine = gamesOf(db, me.id)
    const t = (g: Game) => gameStart(g).getTime()
    const upcoming = mine.filter((g) => !isPast(g)).sort((a, b) => t(a) - t(b))
    const past = mine.filter((g) => isPast(g)).sort((a, b) => t(b) - t(a))
    return [...upcoming, ...past].slice(0, 12)
  }, [db, me.id])

  if (!games.length) {
    return <p className="ts-empty">你還沒有加入任何球局。<Link to="/explore" className="link-btn">去找球局 →</Link></p>
  }
  return (
    <div className="ts-games">
      {games.map((g) => {
        const players = g.playerIds.map((id) => userOf(db, id)).filter((u) => !!u)
        return (
          <button key={g.id} type="button" className="sheet-option ts-game" onClick={() => onPick(g)}>
            <span className="ts-game-top">
              <b className="ellipsis">{g.title}</b>
              {isPast(g) && <em>已結束</em>}
            </span>
            <span className="ts-game-meta">{formatDotDate(g.date)} {g.startTime} · 已加入 {g.playerIds.length} 位</span>
            <span className="ts-game-faces">
              {players.slice(0, 8).map((u) => <Avatar key={u.id} user={u} size={24} />)}
              {players.length > 8 && <i>+{players.length - 8}</i>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

const IconShuffle = () => (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
  </svg>
)

export const IconImport = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="9" cy="8" r="4" />
    <path d="M2 21c0-4 3-6.5 7-6.5 1.6 0 3 .4 4.2 1.1M19 13v8M15.5 17.5 19 21l3.5-3.5" />
  </svg>
)
