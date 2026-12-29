import { useState } from 'react'
import { useStore } from '../lib/store'
import { useUI } from './ui'
import type { UserReportReason } from '../types'

/** 檢舉 reasons, as the player picks them (the server keeps the key). Keep in step with api/action.ts. */
export const USER_REPORT_REASONS: { id: UserReportReason; label: string; hint: string }[] = [
  { id: 'harassment', label: '騷擾', hint: '辱罵、威脅、歧視或一再糾纏' },
  { id: 'inappropriate', label: '不當內容', hint: '色情、暴力、違法或令人不適的文字與照片' },
  { id: 'impersonation', label: '假冒', hint: '冒充其他球友、名人或球隊' },
  { id: 'scam', label: '詐騙', hint: '假球局、騙取費用或個人資料、廣告推銷' },
  { id: 'other', label: '其他', hint: '其他違反服務條款的行為，請在下方說明' },
]

/**
 * 檢舉 a player (from their HOOPER 檔案 or the chat's 更多), or one of their messages (long press in the chat).
 * Afterwards it offers to block them too, unless they already are.
 */
export function ReportUserSheet({ user, message, onClose }: {
  user: { id: string; displayName: string }
  /** the message being reported: its id and what it says (shown so the player sees what they report) */
  message?: { id: string; preview: string }
  onClose: () => void
}) {
  const { db, reportUser, blockUser } = useStore()
  const { toast, confirm } = useUI()
  const [reason, setReason] = useState<UserReportReason | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const needsNote = reason === 'other' && !note.trim()

  const submit = async () => {
    if (!reason || needsNote) return
    setBusy(true)
    const r = await reportUser(user.id, reason, note.trim(), message?.id)
    setBusy(false)
    if (!r.ok) return toast(r.error)
    onClose()
    toast('已收到檢舉，我們會在 24 小時內處理')
    if ((db.blocked ?? []).some((b) => b.id === user.id)) return
    const block = await confirm({
      title: `也要封鎖 ${user.displayName} 嗎？`,
      message: '封鎖後對方無法再傳訊息給你、加你好友或加入你開的球局，你們也會互相看不到檔案。對方不會收到通知。',
      cancelText: '先不要',
      confirmText: '封鎖',
      danger: true,
    })
    if (!block) return
    const b = await blockUser(user.id)
    toast(b.ok ? `已封鎖 ${user.displayName}` : b.error)
  }

  return (
    <div className="sheet-backdrop cs-report-backdrop" onClick={() => !busy && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="ru-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="ru-title">{message ? '檢舉這則訊息' : `檢舉 ${user.displayName}`}</h2>
        {message && <p className="ru-quote">{message.preview}</p>}
        <div className="stack-8" role="radiogroup" aria-label="檢舉原因">
          {USER_REPORT_REASONS.map((r) => (
            <button key={r.id} type="button" role="radio" aria-checked={reason === r.id} className={'sheet-option cs-reason' + (reason === r.id ? ' on' : '')} onClick={() => setReason(r.id)}>
              <b>{r.label}</b>
              <span className="muted small">{r.hint}</span>
            </button>
          ))}
        </div>
        <textarea
          className="ru-note"
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, 500))}
          placeholder={reason === 'other' ? '請說明發生了什麼事（必填）' : '補充說明（選填）'}
          aria-label="補充說明"
          rows={3}
        />
        <p className="cs-hint cs-report-note">檢舉不會通知對方。我們會在 24 小時內審查，確認違規後會移除內容並停權違規帳號。</p>
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>取消</button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={!reason || needsNote || busy}>{busy ? '送出中…' : '送出檢舉'}</button>
        </div>
      </div>
    </div>
  )
}
