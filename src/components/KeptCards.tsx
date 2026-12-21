import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useStore } from '../lib/store'
import { useUI } from './ui'
import type { CardReportReason, KeptCard } from '../types'
import { apiUrl } from '../lib/native'

/** 檢舉 reasons, as the player picks them (the server keeps the key) */
export const REPORT_REASONS: { id: CardReportReason; label: string; hint: string }[] = [
  { id: 'portrait', label: '使用他人照片或肖像', hint: '照片裡的人不是卡片主人，或未經同意' },
  { id: 'impersonation', label: '冒充他人', hint: '假冒其他球員、名人或球隊' },
  { id: 'inappropriate', label: '不當內容', hint: '暴力、色情、歧視、騷擾等' },
  { id: 'other', label: '其他', hint: '侵權或其他違反服務條款的內容' },
]

/** A 球員卡收藏 card, both sides: tap to flip. `actions` go under it (公開, 刪除, 檢舉…). */
export function CardViewer({ card, title, onClose, children }: { card: KeptCard; title?: string; onClose: () => void; children?: ReactNode }) {
  const [back, setBack] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet cs-view" role="dialog" aria-modal="true" aria-labelledby="cs-view-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="cs-view-title" className="ellipsis">{title ?? (card.name || '未命名')}</h2>
        <button
          type="button"
          className={'hc-flip cs-flip' + (back ? ' back' : '')}
          onClick={() => setBack((b) => !b)}
          aria-label={back ? '球員卡反面，點一下翻到正面' : '球員卡正面，點一下翻到反面'}
        >
          <span className="hc-flip-inner">
            <img className="hc-face" src={card.front} alt="" />
            <img className="hc-face hc-face-back" src={card.back} alt="" />
          </span>
        </button>
        <p className="cs-hint">點卡片翻面</p>
        {children}
      </div>
    </div>
  )
}

/** 檢舉 a card someone else shows on their HOOPER 檔案. */
export function ReportCardSheet({ card, onClose }: { card: KeptCard; onClose: () => void }) {
  const { reportCard } = useStore()
  const { toast } = useUI()
  const [reason, setReason] = useState<CardReportReason | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (!reason) return
    setBusy(true)
    const r = await reportCard(card.id, reason)
    setBusy(false)
    if (!r.ok) return toast(r.error)
    toast('已收到檢舉，我們會盡快處理')
    onClose()
  }

  return (
    <div className="sheet-backdrop cs-report-backdrop" onClick={() => !busy && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="cs-report-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="cs-report-title">檢舉這張球員卡</h2>
        <div className="stack-8" role="radiogroup" aria-label="檢舉原因">
          {REPORT_REASONS.map((r) => (
            <button key={r.id} type="button" role="radio" aria-checked={reason === r.id} className={'sheet-option cs-reason' + (reason === r.id ? ' on' : '')} onClick={() => setReason(r.id)}>
              <b>{r.label}</b>
              <span className="muted small">{r.hint}</span>
            </button>
          ))}
        </div>
        <p className="cs-hint cs-report-note">檢舉不會通知卡片主人。我們確認違規後會下架這張卡。</p>
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>取消</button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={!reason || busy}>{busy ? '送出中…' : '送出檢舉'}</button>
        </div>
      </div>
    </div>
  )
}

/**
 * The cards another player shows on their HOOPER 檔案, fetched when the profile opens; each can be
 * opened (both sides) and 檢舉. Nothing shows if they show none.
 */
export function PlayerCards({ userId }: { userId: string }) {
  // tagged with whose they are, so moving to another profile never shows the previous player's cards
  const [loaded, setLoaded] = useState<{ userId: string; cards: KeptCard[] } | null>(null)
  const [viewing, setViewing] = useState<KeptCard | null>(null)
  const [reporting, setReporting] = useState<KeptCard | null>(null)
  const cards = loaded?.userId === userId ? loaded.cards : null

  useEffect(() => {
    let live = true
    fetch(apiUrl(`/api/cards?user=${encodeURIComponent(userId)}`), { credentials: 'same-origin' })
      .then((r) => (r.ok ? (r.json() as Promise<{ cards: KeptCard[] }>) : { cards: [] }))
      .then((d) => live && setLoaded({ userId, cards: d.cards }))
      .catch(() => live && setLoaded({ userId, cards: [] }))
    return () => { live = false }
  }, [userId])

  if (!cards?.length) return null
  return (
    <section className="up-panel up-cards" aria-labelledby="up-cards-title">
      <h2 id="up-cards-title" className="up-panel-title">球員卡收藏</h2>
      <div className="up-cards-row">
        {cards.map((c) => (
          <button key={c.id} type="button" className="cs-card" onClick={() => setViewing(c)} aria-label={`${c.name || '未命名'}，查看球員卡`}>
            <img src={c.front} alt="" loading="lazy" />
          </button>
        ))}
      </div>
      {viewing && (
        <CardViewer card={viewing} onClose={() => setViewing(null)}>
          <div className="btn-pair">
            <button type="button" className="btn btn-ghost" onClick={() => { setReporting(viewing); setViewing(null) }}><span className="pl-danger">檢舉</span></button>
            <button type="button" className="btn btn-primary" onClick={() => setViewing(null)}>關閉</button>
          </div>
        </CardViewer>
      )}
      {reporting && <ReportCardSheet card={reporting} onClose={() => setReporting(null)} />}
    </section>
  )
}
