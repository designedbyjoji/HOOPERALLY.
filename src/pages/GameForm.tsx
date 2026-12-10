import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMe, useStore } from '../lib/store'
import type { GameInput } from '../lib/store'
import { dayOffset, distanceKm, formatKm, gameStart, INTENSITY_HINT, INTENSITY_LABEL } from '../lib/utils'
import type { Intensity } from '../types'
import { Empty, Logo, useUI } from '../components/ui'

const INTENSITIES: Intensity[] = ['high', 'mid', 'low']

export function GameForm() {
  const { id } = useParams()
  const { db, location, createGame, updateGame } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const { confirm, toast } = useUI()
  const editing = id ? db.games.find((g) => g.id === id) : undefined

  const courts = useMemo(
    () => [...db.courts].sort((a, b) => distanceKm(location, a) - distanceKm(location, b)),
    [db.courts, location],
  )

  const initial = {
    title: editing?.title ?? '',
    courtId: editing?.courtId ?? courts[0].id,
    date: editing?.date ?? dayOffset(1),
    startTime: editing?.startTime ?? '20:00',
    endTime: editing?.endTime ?? '22:00',
    intensity: editing?.intensity ?? ('mid' as Intensity),
    capacity: String(editing?.capacity ?? 10),
    paid: (editing?.fee ?? 0) > 0,
    fee: String(editing?.fee || ''),
    notes: editing?.notes ?? '',
  }
  const [f, setF] = useState(initial)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }))
  const dirty = JSON.stringify(f) !== JSON.stringify(initial)

  if (id && !editing) return <Empty>找不到這個球局。</Empty>
  if (editing && editing.hostId !== me.id) return <Empty>只有發起人可以編輯這個球局。</Empty>

  const onCancel = async () => {
    if (dirty) {
      const ok = await confirm({
        title: editing ? '放棄這次的修改？' : '放棄建立球局？',
        message: '已填寫的內容不會被儲存。',
        confirmText: '放棄',
        cancelText: '繼續編輯',
        danger: true,
      })
      if (!ok) return
    }
    nav(-1)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    const capacity = Number(f.capacity)
    const fee = f.paid ? Number(f.fee) : 0
    if (!f.title.trim()) return setError('請輸入球局名稱')
    if (!(capacity >= 2 && capacity <= 30)) return setError('人數限制需在 2–30 人之間')
    if (f.paid && !(fee > 0 && fee <= 5000)) return setError('請輸入 1–5000 之間的費用')
    if (f.startTime === f.endTime) return setError('結束時間不能與開始時間相同')
    if (gameStart(f).getTime() < Date.now() - 60_000) return setError('開始時間已經過了，請重新選擇')

    const input: GameInput = {
      title: f.title.trim(),
      courtId: f.courtId,
      date: f.date,
      startTime: f.startTime,
      endTime: f.endTime,
      intensity: f.intensity,
      capacity,
      fee,
      notes: f.notes.trim(),
    }
    setSaving(true)
    const r = editing ? await updateGame(editing.id, input) : await createGame(input)
    setSaving(false)
    if (!r.ok) return setError(r.error)
    toast(editing ? '球局已更新' : '球局已發布！')
    nav(`/game/${editing ? editing.id : r.value}`, { replace: true })
  }

  return (
    <div className={'screen narrow' + (editing ? '' : ' with-nav')}>
      <header className="form-head phone-only">
        <Logo size={16} />
      </header>
      <h1 className="page-title">{editing ? '編輯球局' : '建立新球局'}</h1>

      <form className="stack" onSubmit={submit}>
        <label className="field">
          <span>球局名稱</span>
          <input value={f.title} onChange={(e) => set('title', e.target.value)} maxLength={30} placeholder="例：週末晚上爽爽局 5 v 5" required />
        </label>
        <label className="field">
          <span>日期</span>
          <input type="date" value={f.date} min={dayOffset(0)} onChange={(e) => set('date', e.target.value)} required />
        </label>
        <div className="grid-2">
          <label className="field">
            <span>開始時間</span>
            <input type="time" value={f.startTime} onChange={(e) => set('startTime', e.target.value)} required />
          </label>
          <label className="field">
            <span>結束時間</span>
            <input type="time" value={f.endTime} onChange={(e) => set('endTime', e.target.value)} required />
          </label>
        </div>
        <label className="field">
          <span>地點 <em className="muted small">（依距離排序，請先確認場地狀態）</em></span>
          <select value={f.courtId} onChange={(e) => set('courtId', e.target.value)}>
            {courts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}（{c.indoor ? '室內' : '戶外'}・{formatKm(distanceKm(location, c))}）
              </option>
            ))}
          </select>
          <small className="muted">{db.courts.find((c) => c.id === f.courtId)?.address}</small>
        </label>
        <fieldset className="field">
          <legend>競技強度</legend>
          <div className="seg seg-intensity">
            {INTENSITIES.map((i) => (
              <button type="button" key={i} className={(f.intensity === i ? 'on ' : '') + `seg-${i}`} aria-pressed={f.intensity === i} onClick={() => set('intensity', i)}>
                {INTENSITY_LABEL[i]}
              </button>
            ))}
          </div>
          <small className="muted">{INTENSITY_HINT[f.intensity]}</small>
        </fieldset>
        <div className="grid-2">
          <label className="field">
            <span>人數限制</span>
            <input inputMode="numeric" value={f.capacity} onChange={(e) => set('capacity', e.target.value.replace(/\D/g, ''))} required />
          </label>
          <div className="field">
            <span>收取費用</span>
            <div className="fee-input">
              <input
                inputMode="numeric"
                aria-label="每人費用"
                value={f.paid ? f.fee : ''}
                placeholder={f.paid ? '$ / 人' : '免費'}
                disabled={!f.paid}
                onChange={(e) => set('fee', e.target.value.replace(/\D/g, ''))}
              />
              <button type="button" role="switch" aria-checked={f.paid} aria-label="是否收費" className={'switch ' + (f.paid ? 'on' : '')} onClick={() => set('paid', !f.paid)}>
                <i />
              </button>
            </div>
          </div>
        </div>
        <label className="field">
          <span>其他說明事項（選填）</span>
          <textarea rows={5} value={f.notes} onChange={(e) => set('notes', e.target.value)} maxLength={500}
            placeholder={'• 比賽規則（幾分、幾戰幾勝）\n• 服裝、球鞋要求\n• 其他注意事項'} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>取消</button>
          <button type="submit" className="btn btn-primary">{editing ? '儲存變更' : '開始招募'}</button>
        </div>
      </form>
    </div>
  )
}
