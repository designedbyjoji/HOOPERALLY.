import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { useStore } from '../lib/store'
import { useUI } from './ui'
import { FigmaCheck, FigmaTrash, IconClose, IconEdit, IconFlag, IconSend } from './Icons'
import { KeptCardShareSheet } from './ShareCard'
import type { CardReportReason, KeptCard, SharedCard } from '../types'

/** 檢舉 reasons, as the player picks them (the server keeps the key) */
export const REPORT_REASONS: { id: CardReportReason; label: string; hint: string }[] = [
  { id: 'portrait', label: '使用他人照片或肖像', hint: '照片裡的人不是卡片主人，或未經同意' },
  { id: 'impersonation', label: '冒充他人', hint: '假冒其他球員、名人或球隊' },
  { id: 'inappropriate', label: '不當內容', hint: '暴力、色情、歧視、騷擾等' },
  { id: 'other', label: '其他', hint: '侵權或其他違反服務條款的內容' },
]

/** Chinese (or Japanese / Korean) characters: set in Chiron, never in Dela */
const CJK = /[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/

/**
 * A 球員卡收藏 card, opened: its name and 隊名 #背號 over it, the card itself (tap to flip), then
 * `children` (公開) and one round `action` button at the foot (刪除, 檢舉).
 * `onShare`: the paper plane top right, given the side showing.
 */
export function CardViewer({ card, title, onClose, onEditInfo, onShare, children, action }: {
  card: SharedCard
  title?: string
  onClose: () => void
  onEditInfo?: () => void
  onShare?: (side: 'front' | 'back') => void
  children?: ReactNode
  action?: ReactNode
}) {
  const [back, setBack] = useState(false)
  const meta = [card.team, card.number && '#' + card.number].filter(Boolean).join(' ')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet cs-view" role="dialog" aria-modal="true" aria-labelledby="cs-view-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="cs-close" onClick={onClose} aria-label="關閉">
          <IconClose width={26} height={26} />
        </button>
        {onShare && (
          <button type="button" className="cs-close cs-share" onClick={() => onShare(back ? 'back' : 'front')} aria-label="分享這張球員卡">
            <IconSend width={26} height={26} />
          </button>
        )}
        <header className="cs-head">
          <h2 id="cs-view-title" className={'ellipsis' + (CJK.test(title ?? card.name) ? ' cjk' : '')}>
            {onEditInfo ? (
              <button type="button" className="cs-name-edit" onClick={onEditInfo}>{card.name || '未命名'}</button>
            ) : (
              title ?? (card.name || '未命名')
            )}
          </h2>
          {onEditInfo ? (
            <button type="button" className={'cs-meta-edit' + (meta ? '' : ' empty')} onClick={onEditInfo} aria-label={meta ? `${meta}，編輯名字、隊名與背號` : '加上隊名與背號'}>
              <span className="ellipsis">{meta || '加上隊名與背號'}</span>
              <IconEdit width={14} height={14} />
            </button>
          ) : (
            meta && <p className="ellipsis">{meta}</p>
          )}
        </header>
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
        {children}
        {action && <div className="cs-foot">{action}</div>}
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
 * One of your own 球員卡收藏 cards, opened: 公開在我的 HOOPER 檔案 and 刪除. Used by 球員卡收藏 and the
 * HOOPER 檔案's 球員卡 tab. `cardId` is looked up in the store, so 公開 shows its new state once saved.
 */
export function OwnCardViewer({ cardId, onClose }: { cardId: string; onClose: () => void }) {
  const { db, setCardPublic, removeCard } = useStore()
  const { confirm, toast } = useUI()
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  // 分享: the side showing when the paper plane was tapped
  const [sharing, setSharing] = useState<'front' | 'back' | null>(null)
  const card = (db.cards ?? []).find((c) => c.id === cardId)
  if (!card) return null

  const togglePublic = async () => {
    if (busy) return
    setBusy(true)
    const r = await setCardPublic(card.id, !card.isPublic)
    setBusy(false)
    if (!r.ok) return toast(r.error)
    toast(card.isPublic ? '已從 HOOPER 檔案隱藏' : '已公開在你的 HOOPER 檔案')
  }

  const remove = async () => {
    const ok = await confirm({ title: `刪除「${card.name || '未命名'}」？`, message: '卡片圖片會從你的帳號刪除，無法復原。', confirmText: '刪除', danger: true })
    if (!ok) return
    const r = await removeCard(card.id)
    if (!r.ok) return toast(r.error)
    onClose()
    toast('已刪除')
  }

  return (
    <>
    <CardViewer
      card={card}
      // Escape closes the 隊名與背號 sheet or the share sheet first
      onClose={() => (editing ? setEditing(false) : sharing ? setSharing(null) : onClose())}
      onEditInfo={() => setEditing(true)}
      // a card taken down after a 檢舉 can't be shared
      onShare={card.hidden ? undefined : setSharing}
      action={<button type="button" className="glass-circle cs-act" onClick={remove} aria-label="刪除這張球員卡"><FigmaTrash width={22} height={26} /></button>}
    >
      {card.hidden ? (
        <p className="cs-down">這張卡因檢舉已被下架，只有你看得到，無法再公開。</p>
      ) : (
        <PublicSwitch on={card.isPublic} onToggle={togglePublic} disabled={busy} />
      )}
    </CardViewer>
    {editing && <CardInfoSheet card={card} onClose={() => setEditing(false)} />}
    {sharing && <KeptCardShareSheet card={card} side={sharing} onClose={() => setSharing(null)} />}
    </>
  )
}

/** 卡片資訊 of one of your own kept cards: its 名字, and the 隊名 and 背號 shown under it when it's opened. */
function CardInfoSheet({ card, onClose }: { card: KeptCard; onClose: () => void }) {
  const { setCardInfo } = useStore()
  const { toast } = useUI()
  const [name, setName] = useState(card.name)
  const [team, setTeam] = useState(card.team)
  const [number, setNumber] = useState(card.number)
  const [busy, setBusy] = useState(false)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    const r = await setCardInfo(card.id, { name: name.trim(), team: team.trim(), number: number.trim() })
    setBusy(false)
    if (!r.ok) return toast(r.error)
    onClose()
  }

  return (
    <div className="sheet-backdrop cs-info-backdrop" onClick={() => !busy && onClose()}>
      <form className="sheet glass-sheet" role="dialog" aria-modal="true" aria-labelledby="cs-info-title" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="glass-sheet-head">
          <h2 id="cs-info-title">卡片資訊</h2>
          <button type="submit" className="glass-circle glass-ok" disabled={busy} aria-label={busy ? '儲存中' : '儲存'}>
            <FigmaCheck width={20} height={15} />
          </button>
        </div>
        <label className="glass-field">
          <span>名字</span>
          <input autoFocus autoComplete="off" maxLength={24} placeholder="Hooper George" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="cs-info-pair">
          <label className="glass-field">
            <span>隊名</span>
            <input autoComplete="off" maxLength={30} placeholder="NTU J-LIS" value={team} onChange={(e) => setTeam(e.target.value)} />
          </label>
          <label className="glass-field cs-info-num">
            <span>#</span>
            <input autoComplete="off" inputMode="numeric" maxLength={3} placeholder="23" aria-label="背號" value={number} onChange={(e) => setNumber(e.target.value.replace(/[^0-9]/g, ''))} />
          </label>
        </div>
      </form>
    </div>
  )
}

/** Someone else's card, opened from their HOOPER 檔案: 關閉, or 檢舉 it. */
export function OtherCardViewer({ card, onClose }: { card: KeptCard; onClose: () => void }) {
  const [reporting, setReporting] = useState(false)
  if (reporting) return <ReportCardSheet card={card} onClose={onClose} />
  return (
    <CardViewer
      card={card}
      onClose={onClose}
      action={<button type="button" className="glass-circle cs-act" onClick={() => setReporting(true)} aria-label="檢舉這張球員卡"><IconFlag width={28} height={28} /></button>}
    />
  )
}

/** 公開在我的 HOOPER 檔案: the switch on a card, a pair of shoes or a playlist of your own. */
export function PublicSwitch({ on, onToggle, disabled = false, hint = '球友可以在你的檔案看到' }: { on: boolean; onToggle: () => void; disabled?: boolean; hint?: string }) {
  return (
    <label className="hc-keep-public">
      <span>
        <b>公開在我的 HOOPER 檔案</b>
        <small>{hint}</small>
      </span>
      <button type="button" role="switch" aria-checked={on} className={'toggle' + (on ? ' on' : '')} onClick={onToggle} disabled={disabled}>
        <i />
      </button>
    </label>
  )
}
