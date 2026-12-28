import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent, ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import type { GameInput } from '../lib/store'
import { dayOffset, distanceKm, formatDotDate, formatKm, gameStart, INTENSITY_EN, INTENSITY_HINT, INTENSITY_LABEL, MAX_PLAYERS } from '../lib/utils'
import type { Court, Game, Intensity } from '../types'
import { Empty, Money, PageHead, Toggle, useUI } from '../components/ui'
import { CourtPickerMap } from '../components/CourtPickerMap'
import { lessMotion, RALLY_MS, RallyOverlay, wait } from '../components/Loader'
import type { RallyPhase } from '../components/Loader'
import { FigmaPerson, IconEdit, IconLock, IconMapsPin, IconPinSolid, IconStepArrow } from '../components/Icons'
import { placesConfigured, usePlaceSearch } from '../lib/places'
import type { PlaceSuggestion } from '../lib/places'

const STEPS = ['基本資料', '選擇地點', '成員設定', '確認資料']
const INTENSITIES: Intensity[] = ['high', 'mid', 'low']
const TITLE_MAX = 15
const MIN_PLAYERS = 2
const DRAFT_KEY = 'hooperally.createDraft'

interface Draft {
  title: string
  date: string
  startTime: string
  endTime: string
  courtId: string
  /** Text in the location box; matches the chosen court's name once one is picked. */
  place: string
  limit: boolean
  capacity: number
  paid: boolean
  fee: string
  intensity: Intensity
  /** 私人球局: only the host's friends see it on 球局地圖. Starts public. */
  isPrivate: boolean
}

interface Saved {
  f: Draft
  step: number
}

function loadDraft(): Saved | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY)
    return raw ? (JSON.parse(raw) as Saved) : null
  } catch {
    return null
  }
}

/** Create (/create) or edit (/game/:id/edit) a game, in four steps. */
export function GameForm() {
  const { id } = useParams()
  const { db, location, createGame, updateGame } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const { confirm, toast } = useUI()
  const editing = id ? db.games.find((g) => g.id === id) : undefined

  // 收藏球場: the default (主場) first, then the rest in the order they were saved
  const favorites = useMemo(
    () =>
      [...db.favoriteCourts]
        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.createdAt - b.createdAt)
        .flatMap((fav) => {
          const court = db.courts.find((c) => c.id === fav.courtId)
          return court ? [{ court, isDefault: fav.isDefault }] : []
        }),
    [db.favoriteCourts, db.courts],
  )
  const favIds = useMemo(() => new Set(favorites.map((x) => x.court.id)), [favorites])
  // 更多球場 (•••): every court any player has saved, most saved first, then nearest; yours included
  const savedCourts = useMemo(
    () =>
      db.courts
        .filter((c) => (c.saves ?? 0) > 0 || favIds.has(c.id))
        .sort((a, b) => (b.saves ?? 0) - (a.saves ?? 0) || distanceKm(location, a) - distanceKm(location, b)),
    [db.courts, favIds, location],
  )
  // saved courts first, then by distance
  const courts = useMemo(
    () =>
      [...db.courts].sort(
        (a, b) => Number(favIds.has(b.id)) - Number(favIds.has(a.id)) || distanceKm(location, a) - distanceKm(location, b),
      ),
    [db.courts, location, favIds],
  )

  const [initial] = useState<Draft>(() => {
    if (editing) {
      return {
        title: editing.title,
        date: editing.date,
        startTime: editing.startTime,
        endTime: editing.endTime,
        courtId: editing.courtId,
        place: db.courts.find((c) => c.id === editing.courtId)?.name ?? '',
        limit: editing.capacity < MAX_PLAYERS,
        capacity: editing.capacity,
        paid: editing.fee > 0,
        fee: editing.fee ? String(editing.fee) : '',
        intensity: editing.intensity,
        isPrivate: !!editing.isPrivate,
      }
    }
    return {
      title: '',
      date: dayOffset(1),
      startTime: '20:00',
      endTime: '22:00',
      // start from the 主場 saved in 收藏球場, if there is one
      courtId: favorites.find((x) => x.isDefault)?.court.id ?? '',
      place: favorites.find((x) => x.isDefault)?.court.name ?? '',
      limit: true,
      capacity: 10,
      paid: false,
      fee: '',
      intensity: 'mid',
      isPrivate: false,
    }
  })
  // 載入歷史紀錄: games this user hosted before, newest first, one per name + court
  const history = useMemo(() => {
    if (editing) return []
    const seen = new Set<string>()
    return db.games
      .filter((g) => g.hostId === me.id)
      .sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime) || b.createdAt - a.createdAt)
      .filter((g) => {
        const key = `${g.title.trim()}|${g.courtId}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .slice(0, 30)
  }, [editing, db.games, me.id])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [favOnly, setFavOnly] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [saved] = useState(() => (editing ? null : loadDraft()))
  // a draft saved before 私人球局 existed has no isPrivate
  const [f, setF] = useState<Draft>(saved?.f ? { ...saved.f, isPrivate: !!saved.f.isPrivate } : initial)
  // Editing starts on the card (確認資料): tap what to change, fix it, and come straight back.
  const [step, setStep] = useState(saved?.step ?? (editing ? 3 : 0))
  const [print, setPrint] = useState<RallyPhase | null>(null)
  const [fromSummary, setFromSummary] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setF((s) => ({ ...s, [k]: v }))
  // 注音 / 拼音 typing: the name may run past the limit while a word is still being composed;
  // it is cut to the limit once the word is chosen, so the IME is never interrupted mid-word.
  const composing = useRef(false)

  // Keep an unfinished new game when the user leaves and comes back (same tab).
  useEffect(() => {
    if (!editing) sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ f, step } satisfies Saved))
  }, [editing, f, step])

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [step])

  if (id && !editing) return <Empty>找不到這個球局。</Empty>
  if (editing && editing.hostId !== me.id) return <Empty>只有發起人可以編輯這個球局。</Empty>

  const court = db.courts.find((c) => c.id === f.courtId)
  const titleMax = Math.max(TITLE_MAX, [...initial.title].length)
  const clipTitle = (v: string) => {
    const chars = [...v]
    if (chars.length <= titleMax) return v
    toast(`球局名稱最多 ${titleMax} 個字`)
    return chars.slice(0, titleMax).join('')
  }

  /** Checks one step; returns the problem to show, if any. */
  const check = (s: number): string | null => {
    if (s === 0) {
      if (!f.title.trim()) return '請為這場球局命名'
      if ([...f.title].length > titleMax) return `球局名稱最多 ${titleMax} 個字`
      if (!f.date) return '請選擇日期'
      if (f.startTime === f.endTime) return '結束時間不能與開始時間相同'
      if (gameStart(f).getTime() < Date.now() - 60_000) return '開始時間已經過了，請重新選擇'
    }
    if (s === 1 && !court) return '請從清單、地圖或 Google 搜尋結果選擇一個地點'
    if (s === 2) {
      if (f.limit && !(f.capacity >= MIN_PLAYERS && f.capacity <= MAX_PLAYERS)) return `人數限制需在 ${MIN_PLAYERS}–${MAX_PLAYERS} 人之間`
      const fee = Number(f.fee)
      if (f.paid && !(fee > 0 && fee <= 5000)) return '請輸入 1–5000 元之間的費用'
    }
    return null
  }

  const go = (s: number) => {
    setError('')
    setStep(s)
    if (s === 3) setFromSummary(false)
  }
  /** From the card: open the step that holds this item; 完成 brings you back to the card. */
  const editStep = (s: number) => {
    setFromSummary(true)
    go(s)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (step < 3) {
      const problem = check(step)
      return problem ? setError(problem) : go(fromSummary ? 3 : step + 1)
    }
    if (saving) return
    for (const s of [0, 1, 2]) {
      const problem = check(s)
      if (problem) {
        go(s)
        return setError(problem)
      }
    }
    const input: GameInput = {
      title: f.title.trim(),
      courtId: f.courtId,
      date: f.date,
      startTime: f.startTime,
      endTime: f.endTime,
      intensity: f.intensity,
      capacity: f.limit ? f.capacity : MAX_PLAYERS,
      fee: f.paid ? Number(f.fee) : 0,
      notes: editing?.notes ?? '',
      isPrivate: f.isPrivate,
    }
    setSaving(true)
    setError('')
    // RallyOverlay (components/Loader): the court draws itself while the game is saved, at least as
    // long as RALLY_MS.min; a slow server keeps the ball dribbling until it answers.
    const still = lessMotion()
    const ms = (n: number) => (still ? Math.min(n, 150) : n)
    setPrint('working')
    const [r] = await Promise.all([
      editing ? updateGame(editing.id, input) : createGame(input),
      wait(ms(RALLY_MS.min)),
    ])
    if (!r.ok) {
      setPrint('failed')
      await wait(ms(RALLY_MS.fail))
      setPrint(null)
      setSaving(false)
      return setError(r.error)
    }
    if (!editing) sessionStorage.removeItem(DRAFT_KEY)
    setPrint('done')
    await wait(ms(RALLY_MS.done))
    setPrint('leaving')
    await wait(ms(RALLY_MS.leave))
    setSaving(false)
    nav(`/game/${editing ? editing.id : r.value}`, { replace: true })
  }

  /** Copies a past game into the form (date and time stay as they are now), then opens the card to check it. */
  const importGame = async (g: Game) => {
    setHistoryOpen(false)
    const touched = JSON.stringify(f) !== JSON.stringify(initial)
    if (touched) {
      const ok = await confirm({ title: '覆蓋目前填寫的內容？', message: `會用「${g.title}」的名稱、地點、人數、費用、強度與公開設定取代目前的內容，日期與時間不變。`, confirmText: '載入', cancelText: '取消' })
      if (!ok) return
    }
    const c = db.courts.find((x) => x.id === g.courtId)
    const next: Draft = {
      ...f,
      title: [...g.title].slice(0, TITLE_MAX).join(''),
      courtId: c ? c.id : '',
      place: c?.name ?? '',
      limit: g.capacity < MAX_PLAYERS,
      capacity: g.capacity < MAX_PLAYERS ? g.capacity : f.capacity,
      paid: g.fee > 0,
      fee: g.fee > 0 ? String(g.fee) : '',
      intensity: g.intensity,
      isPrivate: !!g.isPrivate,
    }
    setF(next)
    // Date / time first if they no longer work, then the place if that court is gone; otherwise the card.
    const firstBad = gameStart(next).getTime() < Date.now() - 60_000 || next.startTime === next.endTime ? 0 : !c ? 1 : 3
    go(firstBad)
    setFromSummary(firstBad !== 3) // a step opened to fix something returns to the card on 完成
    toast(firstBad === 1 ? '原本的球場已不存在，請重新選擇地點' : `已載入「${g.title}」`)
  }

  const onCancel = async () => {
    if (JSON.stringify(f) !== JSON.stringify(initial)) {
      const ok = await confirm({ title: '放棄這次的修改？', message: '已修改的內容不會被儲存。', confirmText: '放棄', cancelText: '繼續編輯', danger: true })
      if (!ok) return
    }
    nav(-1)
  }

  // The map shows the courts players actually use: the built-in ones, any court that has had a game,
  // any court someone saved, plus your own saved courts and the one being chosen. Search finds all.
  const usedIds = new Set(db.games.map((g) => g.courtId))
  const mapCourts = courts.filter((c) =>
    c.id === f.courtId || favIds.has(c.id) || (!favOnly && (!c.placeId || usedIds.has(c.id) || (c.saves ?? 0) > 0)),
  )

  const confirmBtn = (
    <button type="submit" className="pill-btn" disabled={saving}>
      {step < 3 ? (fromSummary ? '完成' : '確認') : editing ? '儲存變更' : '建立球局'}
    </button>
  )

  return (
    <div className="page create">
      <PageHead
        lines={editing ? ['EDIT.', 'GAME.'] : ['CREATE.', 'GAME.']}
        label={editing ? '編輯球局' : '建立球局'}
        right={
          editing ? (
            <button type="button" className="text-btn" onClick={onCancel}>取消</button>
          ) : (
            history.length > 0 && (
              <button type="button" className="history-btn" onClick={() => setHistoryOpen(true)} aria-haspopup="dialog">
                載入歷史紀錄
              </button>
            )
          )
        }
      />
      <Stepper step={step} onBack={go} />

      <form className={`create-body step-${step}`} onSubmit={submit} noValidate>
        {step === 0 && (
          <>
            <div className="title-field">
              <input
                className="title-input"
                value={f.title}
                onCompositionStart={() => {
                  composing.current = true
                }}
                onCompositionEnd={(e) => {
                  composing.current = false
                  set('title', clipTitle(e.currentTarget.value))
                }}
                onChange={(e) => set('title', composing.current ? e.target.value : clipTitle(e.target.value))}
                placeholder="新球局"
                aria-label="球局名稱"
                autoComplete="off"
                enterKeyHint="next"
                style={{ width: `${Math.max(5, [...f.title].length + 1.2)}em` }}
              />
              <div className="title-meta">
                <span>命名這場球局</span>
                <span className={[...f.title].length > titleMax ? 'over' : undefined}>({[...f.title].length} / {titleMax})</span>
              </div>
            </div>
            <Card error={error} action={confirmBtn}>
              <h3 className="card-label">日期</h3>
              <NativePicker type="date" label="日期" value={f.date} min={editing ? undefined : dayOffset(0)} onChange={(v) => set('date', v)}>
                <span className="white-box">{formatDotDate(f.date)}</span>
              </NativePicker>
              <h3 className="card-label">時間</h3>
              <div className="white-box time-box">
                <TimePicker label="開始時間" value={f.startTime} onChange={(v) => set('startTime', v)} />
                <span aria-hidden>-</span>
                <TimePicker label="結束時間" value={f.endTime} onChange={(v) => set('endTime', v)} />
              </div>
              {f.endTime < f.startTime && <p className="card-hint">結束時間早於開始時間，視為隔天結束。</p>}
            </Card>
          </>
        )}

        {step === 1 && (
          <>
            <CourtPickerMap
              courts={mapCourts}
              favoriteIds={favIds}
              favoritesOnly={favOnly}
              onFavoritesOnly={favorites.length > 0 ? setFavOnly : undefined}
              selectedId={f.courtId}
              onSelect={(cid) => setF((s) => ({ ...s, courtId: cid, place: db.courts.find((c) => c.id === cid)?.name ?? s.place }))}
            />
            <Card error={error} action={confirmBtn}>
              <h3 className="card-label">球局地點</h3>
              <CourtSearch
                courts={courts}
                value={f.place}
                selected={court}
                onType={(v) => setF((s) => ({ ...s, place: v, courtId: courts.find((c) => c.name === v.trim())?.id ?? '' }))}
                onPick={(id, name) => setF((s) => ({ ...s, place: name, courtId: id }))}
              />
              {court && (
                <p className="card-hint">
                  {court.address}・{court.indoor ? '室內' : '戶外'}・{formatKm(distanceKm(location, court))}
                </p>
              )}
              <div className="fav-pick">
                <h4 className="fav-pick-label">收藏球場</h4>
                {favorites.length > 0 || savedCourts.length > 0 ? (
                  <div className="fav-chips">
                    {favorites.slice(0, 2).map(({ court: c, isDefault }) => (
                      <button
                        type="button"
                        key={c.id}
                        className={'btn fav-chip ' + (c.id === f.courtId ? 'btn-primary on' : 'btn-ghost')}
                        aria-pressed={c.id === f.courtId}
                        onClick={() => setF((s) => ({ ...s, courtId: c.id, place: c.name }))}
                      >
                        <span className="ellipsis">{c.name}</span>
                        {isDefault && <span className="fav-main">主場</span>}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="btn btn-ghost fav-more"
                      aria-label="更多球場"
                      aria-haspopup="dialog"
                      onClick={() => setMoreOpen(true)}
                    >
                      <span aria-hidden>•••</span>
                    </button>
                  </div>
                ) : (
                  <p className="card-hint">
                    還沒有收藏球場。<Link to="/me/courts" className="fav-link">到個人檔案收藏常去的球場 →</Link>
                  </p>
                )}
              </div>
            </Card>
          </>
        )}

        {step === 2 && (
          <>
            <Card
              title="私人球局"
              sub={f.isPrivate ? '只有你的好友能在球局地圖看到' : '所有球友都能在球局地圖看到'}
              toggle={<Toggle label="私人球局" on={f.isPrivate} onChange={(v) => set('isPrivate', v)} />}
            >
              <div className={'big-value privacy-value' + (f.isPrivate ? '' : ' off')}>
                {f.isPrivate && <IconLock width={34} height={34} strokeWidth={2.2} aria-hidden />}
                <span className="big-word">{f.isPrivate ? '私人' : '公開'}</span>
              </div>
              {f.isPrivate && <p className="card-hint">收到你分享的連結、QR code 或聊天邀請的球友，仍然可以加入。</p>}
            </Card>

            <Card title="人數限制" sub="容許加入球局的最多人數" toggle={<Toggle label="限制人數" on={f.limit} onChange={(v) => set('limit', v)} />}>
              <div className={'big-value' + (f.limit ? '' : ' off')}>
                {f.limit ? (
                  <>
                    <span className="num">{f.capacity}</span>
                    <span className="unit">人</span>
                    <span className="step-btns">
                      <button type="button" aria-label="增加人數" disabled={f.capacity >= MAX_PLAYERS} onClick={() => set('capacity', Math.min(MAX_PLAYERS, f.capacity + 1))}>
                        <IconStepArrow />
                      </button>
                      <button type="button" aria-label="減少人數" disabled={f.capacity <= MIN_PLAYERS} onClick={() => set('capacity', Math.max(MIN_PLAYERS, f.capacity - 1))}>
                        <IconStepArrow down />
                      </button>
                    </span>
                  </>
                ) : (
                  <span className="big-word">不限人數</span>
                )}
              </div>
            </Card>

            <Card title="收取費用" sub="向加入球友收取費用" toggle={<Toggle label="收取費用" on={f.paid} onChange={(v) => set('paid', v)} />}>
              {f.paid ? (
                <label className="big-value fee-value">
                  <input
                    className="num"
                    inputMode="numeric"
                    aria-label="每人費用（元）"
                    value={f.fee}
                    placeholder="0"
                    onChange={(e) => set('fee', e.target.value.replace(/\D/g, '').slice(0, 4))}
                    style={{ width: `${Math.max(1, f.fee.length) * 0.56 + 0.1}em` }}
                  />
                  <span className="unit">元 / 人</span>
                </label>
              ) : (
                <div className="big-value off">
                  <span className="big-word">免費</span>
                </div>
              )}
            </Card>

            <Card title="競技強度" sub="球局預估強度" error={error} action={confirmBtn}>
              <div className="intensity-pick">
                <div className={`intensity-block i-${f.intensity}`} aria-live="polite">
                  <b>{INTENSITY_LABEL[f.intensity]}</b>
                  <span>{INTENSITY_EN[f.intensity]}</span>
                </div>
                <div className="intensity-dots" role="radiogroup" aria-label="競技強度">
                  {INTENSITIES.map((i) => (
                    <button
                      type="button"
                      key={i}
                      role="radio"
                      aria-checked={f.intensity === i}
                      aria-label={INTENSITY_LABEL[i]}
                      className={`intensity-dot i-${i}` + (f.intensity === i ? ' on' : '')}
                      onClick={() => set('intensity', i)}
                    >
                      {i === 'high' ? 'H' : i === 'mid' ? 'M' : 'L'}
                    </button>
                  ))}
                </div>
              </div>
              <p className="card-hint">{INTENSITY_HINT[f.intensity]}</p>
            </Card>
          </>
        )}

        {step === 3 && court && (
          <Card error={error} action={confirmBtn} className="summary">
            <p className="sum-tip">點任一項目即可修改</p>
            <div className="sum-facts">
            <Editable label="修改人數限制" onEdit={() => editStep(2)}>
            <div className="sum-row">
              <div>
                <h3 className="sum-label">人數限制</h3>
                <div className="sum-value">
                  {f.limit ? <><span className="num">{f.capacity}</span><span className="unit">人</span></> : <span className="sum-word">不限</span>}
                </div>
              </div>
              {f.limit && (
                <div className={'people' + (f.capacity > 10 ? ' many' : '')} aria-hidden>
                  {Array.from({ length: f.capacity }, (_, i) => <FigmaPerson key={i} />)}
                </div>
              )}
            </div>
            </Editable>
            <Editable label="修改收取費用" onEdit={() => editStep(2)}>
            <div className="sum-row">
              <div>
                <h3 className="sum-label">收取費用</h3>
                <div className="sum-value">
                  {f.paid ? <><span className="num">{Number(f.fee)}</span><span className="unit">元 / 人</span></> : <span className="sum-word">免費</span>}
                </div>
              </div>
              {f.paid && <Money amount={Number(f.fee)} />}
            </div>
            </Editable>
            <Editable label="修改公開設定" onEdit={() => editStep(2)}>
              <h3 className="sum-label">球局類型</h3>
              <div className="sum-value privacy-value">
                {f.isPrivate && <IconLock width={24} height={24} strokeWidth={2.2} aria-hidden />}
                <span className="sum-word">{f.isPrivate ? '私人' : '公開'}</span>
              </div>
            </Editable>
            <Editable label="修改競技強度" onEdit={() => editStep(2)}>
              <h3 className="sum-label">競技強度</h3>
              <span className={`intensity-tag i-${f.intensity}`}>
                <b>{INTENSITY_LABEL[f.intensity]}</b> {INTENSITY_EN[f.intensity]}
              </span>
            </Editable>
            </div>
            <div className="sum-ident">
            <Editable label="修改球局名稱" onEdit={() => editStep(0)}>
              <h2 className="sum-title">{f.title.trim()}</h2>
            </Editable>
            <div className="sum-when">
              <Editable label="修改日期與時間" onEdit={() => editStep(0)}>
                <span>{formatDotDate(f.date)}&emsp;{f.startTime} - {f.endTime}</span>
              </Editable>
              <Editable label="修改地點" onEdit={() => editStep(1)}>
                <span className="sum-place"><IconPinSolid /> {court.name}</span>
              </Editable>
            </div>
            </div>
          </Card>
        )}
      </form>

      {print && (
        <RallyOverlay
          phase={print}
          working={editing ? '儲存中' : '建立球局中'}
          done={editing ? '球局已更新' : '球局已建立'}
          failed={editing ? '沒有儲存成功' : '沒有建立成功'}
        />
      )}

      {moreOpen && (
        <SavedCourtsSheet
          courts={savedCourts}
          mainId={favorites.find((x) => x.isDefault)?.court.id}
          selectedId={f.courtId}
          location={location}
          onPick={(c) => {
            setF((s) => ({ ...s, courtId: c.id, place: c.name }))
            setMoreOpen(false)
          }}
          onClose={() => setMoreOpen(false)}
        />
      )}

      {historyOpen && (
        <HistorySheet games={history} courts={db.courts} onPick={(g) => void importGame(g)} onClose={() => setHistoryOpen(false)} />
      )}
    </div>
  )
}

/* ---------- pieces ---------- */

/** 載入歷史紀錄: pick a game you hosted before to start from it. */
function HistorySheet({ games, courts, onPick, onClose }: { games: Game[]; courts: Court[]; onPick: (g: Game) => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet history-sheet" role="dialog" aria-modal="true" aria-labelledby="history-title" onClick={(e) => e.stopPropagation()}>
        <div>
          <h2 id="history-title">載入歷史紀錄</h2>
          <p className="history-sub">名稱、地點、人數等資訊沿用目前的設定。</p>
        </div>
        <ul className="history-list">
          {games.map((g) => {
            const court = courts.find((c) => c.id === g.courtId)
            return (
              <li key={g.id}>
                <button type="button" className="sheet-option history-item" onClick={() => onPick(g)}>
                  <span className="history-top">
                    <b className="ellipsis">{g.title}</b>
                    <span className="history-date">{formatDotDate(g.date)}</span>
                  </span>
                  <span className="history-meta ellipsis">
                    <IconPinSolid /> {court?.name ?? '球場已不存在'}
                  </span>
                  <span className="history-meta">
                    <span className={`history-int i-${g.intensity}`}>{INTENSITY_LABEL[g.intensity]}</span>
                    {g.capacity < MAX_PLAYERS ? `${g.capacity} 人` : '不限人數'}・{g.fee > 0 ? `${g.fee} 元 / 人` : '免費'}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>取消</button>
      </div>
    </div>
  )
}

/** 更多球場 (••• under 收藏球場): every court players have saved; tap one to make it the game's place. */
function SavedCourtsSheet({
  courts,
  mainId,
  selectedId,
  location,
  onPick,
  onClose,
}: {
  courts: Court[]
  mainId?: string
  selectedId: string
  location: { lat: number; lng: number }
  onPick: (c: Court) => void
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet history-sheet" role="dialog" aria-modal="true" aria-labelledby="saved-courts-title" onClick={(e) => e.stopPropagation()}>
        <div>
          <h2 id="saved-courts-title">更多球場</h2>
          <p className="history-sub">所有球友收藏的球場，依收藏人數排序。</p>
        </div>
        {courts.length > 0 ? (
          <ul className="history-list">
            {courts.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className={'sheet-option history-item saved-court' + (c.id === selectedId ? ' on' : '')}
                  aria-pressed={c.id === selectedId}
                  onClick={() => onPick(c)}
                >
                  <span className="history-top">
                    <b className="ellipsis">
                      {c.name}
                      {c.id === mainId && <span className="fav-main">主場</span>}
                    </b>
                    <span className="history-date">{c.saves ?? 0} 人收藏</span>
                  </span>
                  <span className="history-meta ellipsis">
                    <IconPinSolid /> {c.address}・{c.indoor ? '室內' : '戶外'}・{formatKm(distanceKm(location, c))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">還沒有球友收藏球場。</p>
        )}
        <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>取消</button>
      </div>
    </div>
  )
}

/** One item on the 確認資料 card: tap (or Enter / Space) to open the step that changes it. */
export function Editable({ label, onEdit, children }: { label: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div
      className="sum-edit"
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={onEdit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onEdit()
        }
      }}
    >
      {children}
      <IconEdit className="sum-edit-icon" width={16} height={16} />
    </div>
  )
}

/** The steps across the top (also 刊登賽事's). steps: their names, the last being 確認資料. */
export function Stepper({ step, onBack, steps = STEPS }: { step: number; onBack: (s: number) => void; steps?: readonly string[] }) {
  const last = step === steps.length - 1
  // The last step (確認資料) only appears once you reach it, as in the design.
  const shown = last ? steps : steps.slice(0, -1)
  return (
    <ol className={'stepper' + (last ? ' with-labels' : '')} aria-label={`第 ${step + 1} 步，共 ${steps.length} 步`}>
      {shown.map((label, i) => (
        <li key={label} className={'stepper-item' + (i < step ? ' done' : i === step ? ' current' : '')} aria-current={i === step ? 'step' : undefined}>
          {i > 0 && <span className="stepper-line" aria-hidden />}
          {i === step ? (
            <span className="stepper-pill">{label}</span>
          ) : i < step ? (
            <button type="button" className="stepper-dot" onClick={() => onBack(i)} aria-label={`回到第 ${i + 1} 步：${label}`}>
              {i + 1}
              {last && <span className="stepper-label" aria-hidden>{label}</span>}
            </button>
          ) : (
            <span className="stepper-dot" aria-label={`第 ${i + 1} 步：${label}`}>{i + 1}</span>
          )}
        </li>
      ))}
    </ol>
  )
}

export function Card({
  title,
  sub,
  toggle,
  action,
  error,
  className = '',
  children,
}: {
  title?: string
  sub?: string
  toggle?: ReactNode
  action?: ReactNode
  error?: string
  className?: string
  children: ReactNode
}) {
  return (
    <section className={'form-card ' + className}>
      {title && (
        <div className="form-card-head">
          <h3>{title}</h3>
          {sub && <span>{sub}</span>}
        </div>
      )}
      {children}
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="form-card-foot">
        <span className="mini-mark" aria-hidden>HOOPERALLY.</span>
        {toggle ?? action}
      </footer>
    </section>
  )
}

/** A native date / time input laid invisibly over custom-formatted text, so the OS picker still opens. */
function NativePicker({
  type,
  label,
  value,
  min,
  onChange,
  children,
}: {
  type: 'date' | 'time'
  label: string
  value: string
  min?: string
  onChange: (v: string) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <span className="native-picker">
      {children}
      <input
        ref={ref}
        type={type}
        aria-label={label}
        value={value}
        min={min}
        required
        onChange={(e) => e.target.value && onChange(e.target.value)}
        onClick={() => {
          try {
            ref.current?.showPicker()
          } catch {
            /* the browser opens its own picker */
          }
        }}
      />
    </span>
  )
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'))
const finePointer = () => window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false

/**
 * A time. Phones keep the system time wheel (the invisible native input). With a mouse we show our own
 * hour / minute popover instead: desktop Safari and Firefox have no time popup, so a hidden time
 * input there does nothing when clicked.
 */
function TimePicker({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [fine] = useState(finePointer)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const [h, m] = value.split(':')
  const minutes = MINUTES.includes(m) ? MINUTES : [...MINUTES, m].sort()

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    // bring the chosen hour and minute into view
    box.current?.querySelectorAll<HTMLElement>('.tp-col .on').forEach((el) => el.scrollIntoView({ block: 'center' }))
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!fine) {
    return (
      <NativePicker type="time" label={label} value={value} onChange={onChange}>
        {value}
      </NativePicker>
    )
  }

  return (
    <span className="time-picker" ref={box}>
      <button type="button" className="tp-btn" aria-label={`${label}：${value}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {value}
      </button>
      {open && (
        <span className="tp-pop" role="dialog" aria-label={label}>
          <span className="tp-col" role="listbox" aria-label="時">
            {HOURS.map((x) => (
              <button type="button" key={x} role="option" aria-selected={x === h} className={x === h ? 'on' : ''} onClick={() => onChange(`${x}:${m}`)}>
                {x}
              </button>
            ))}
          </span>
          <span className="tp-col" role="listbox" aria-label="分">
            {minutes.map((x) => (
              <button type="button" key={x} role="option" aria-selected={x === m} className={x === m ? 'on' : ''} onClick={() => { onChange(`${h}:${x}`); setOpen(false) }}>
                {x}
              </button>
            ))}
          </span>
        </span>
      )}
    </span>
  )
}

type Option = { kind: 'court'; court: Court } | { kind: 'place'; place: PlaceSuggestion }
const optionId = (o: Option) => (o.kind === 'court' ? `court-${o.court.id}` : `place-${o.place.placeId}`)

/**
 * The location box: our courts first, then (once two characters are typed) any place on Google Maps.
 * Picking a Google place saves it as a court, so the player can play wherever they really play.
 */
function CourtSearch({
  courts,
  value,
  selected,
  onType,
  onPick,
}: {
  courts: Court[]
  value: string
  selected?: Court
  onType: (v: string) => void
  onPick: (courtId: string, name: string) => void
}) {
  const { location, addPlace } = useStore()
  const { toast } = useUI()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState(false)
  const chosen = !!selected && selected.name === value
  const q = value.trim().toLowerCase()
  const google = usePlaceSearch(chosen ? '' : value, location)

  // Once a court is chosen, show the whole list again so it is easy to switch.
  const local = chosen ? courts : courts.filter((c) => !q || c.name.toLowerCase().includes(q) || c.address.includes(q))
  const byPlace = new Map(courts.filter((c) => c.placeId).map((c) => [c.placeId!, c]))
  const known = google.results.flatMap((p) => {
    const c = byPlace.get(p.placeId)
    return c && !local.includes(c) ? [c] : []
  })
  const options: Option[] = [
    ...[...local, ...known].map((court) => ({ kind: 'court' as const, court })),
    ...google.results.filter((p) => !byPlace.has(p.placeId)).map((place) => ({ kind: 'place' as const, place })),
  ]
  const firstPlace = options.findIndex((o) => o.kind === 'place')

  const pick = async (o: Option) => {
    setOpen(false)
    if (o.kind === 'court') return onPick(o.court.id, o.court.name)
    if (busy) return
    setBusy(true)
    try {
      const place = await google.take(o.place)
      const r = await addPlace(place)
      if (r.ok) onPick(r.value, place.name)
      else toast(r.error)
    } catch (e) {
      toast((e as Error).message)
    }
    setBusy(false)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      setActive((a) => (options.length ? (a + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length : 0))
    } else if (e.key === 'Enter' && open && options[active]) {
      e.preventDefault()
      pick(options[active])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  const searching = !chosen && placesConfigured && [...q].length >= 2

  return (
    <div className="combo">
      <input
        className="white-box"
        value={busy ? '儲存地點中…' : value}
        placeholder="搜尋球場或任何地點"
        aria-label="球局地點"
        role="combobox"
        aria-expanded={open}
        aria-controls="court-options"
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? optionId(options[active]) : undefined}
        autoComplete="off"
        disabled={busy}
        onChange={(e) => {
          onType(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKey}
      />
      {open && (
        <ul className="combo-list" id="court-options" role="listbox">
          {options.length === 0 && !searching && <li className="combo-empty">找不到這個球場{placesConfigured && [...q].length < 2 ? '，再多打一個字搜尋 Google 地圖' : ''}</li>}
          {options.map((o, i) => (
            <li
              key={optionId(o)}
              id={optionId(o)}
              role="option"
              aria-selected={o.kind === 'court' && o.court.id === selected?.id}
              className={(i === active ? 'active' : '') + (i === firstPlace ? ' combo-first-place' : '')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o)}
            >
              {o.kind === 'court' ? (
                <>
                  <b>{o.court.name}</b>
                  <span>{o.court.address}</span>
                </>
              ) : (
                <>
                  <b className="combo-place"><IconMapsPin width={11} height={16} /> {o.place.name}</b>
                  <span>{o.place.detail}</span>
                </>
              )}
            </li>
          ))}
          {searching && google.loading && firstPlace < 0 && <li className="combo-empty" role="presentation">搜尋 Google 地圖中…</li>}
          {searching && google.error && <li className="combo-empty" role="presentation">{google.error}</li>}
          {searching && !google.loading && !google.error && options.length === 0 && <li className="combo-empty" role="presentation">Google 地圖上也找不到這個地點</li>}
        </ul>
      )}
    </div>
  )
}

