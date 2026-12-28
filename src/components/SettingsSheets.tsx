import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../lib/store'
import { LIVE_KINDS, setLiveKind, useLivePrefs } from '../lib/livePrefs'
import { Avatar, useUI } from './ui'
import { IconClose } from './Icons'
import dbjSvg from '../assets/DBJ.svg'
import wordmarkSvg from '../assets/HOOPERALLY..svg'

/** The developer's Instagram (Designed by Joji). */
const INSTAGRAM_URL = 'https://www.instagram.com/jojicoltd'

/**
 * A sheet opened from 設定與動態, over it: glass, an X top-left and its title in the middle.
 * `onClose` takes it away, back to 設定與動態.
 */
export function SubSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="sheet-backdrop sg-sub-backdrop" onClick={onClose}>
      <div className="sheet sg-sheet sg-sub" role="dialog" aria-modal="true" aria-labelledby="sg-sub-title" onClick={(e) => e.stopPropagation()}>
        <header className="sg-head">
          <button type="button" className="sg-close" onClick={onClose} aria-label="返回"><IconClose width={24} height={24} /></button>
          <h2 id="sg-sub-title">{title}</h2>
        </header>
        {children}
      </div>
    </div>
  )
}

/** 已封鎖的用戶: everyone you blocked, each with 解除封鎖. */
export function BlockedSheet({ onClose }: { onClose: () => void }) {
  const { db, unblockUser } = useStore()
  const { confirm, toast } = useUI()
  const [busy, setBusy] = useState<string | null>(null)
  const blocked = db.blocked ?? []

  const unblock = async (id: string, name: string) => {
    if (busy) return
    if (!(await confirm({ title: `解除封鎖 ${name}？`, message: '對方可以再看到你的檔案、傳訊息給你、加你好友。', confirmText: '解除封鎖' }))) return
    setBusy(id)
    const r = await unblockUser(id)
    setBusy(null)
    toast(r.ok ? `已解除封鎖 ${name}` : r.error)
  }

  return (
    <SubSheet title="已封鎖的用戶" onClose={onClose}>
      {blocked.length === 0 ? (
        <p className="sg-empty">你沒有封鎖任何人。<br />在球友的檔案右上角可以封鎖對方。</p>
      ) : (
        <ul className="sg-blocked">
          {blocked.map((u) => (
            <li key={u.id}>
              <Link to={`/user/${u.id}`} className="sg-blocked-who" onClick={onClose}>
                <Avatar user={u} size={44} />
                <span>
                  <b className="ellipsis">{u.displayName}</b>
                  <small className="ellipsis">@{u.handle}</small>
                </span>
              </Link>
              <button type="button" className="glass-chip sg-unblock" onClick={() => unblock(u.id, u.displayName)} disabled={busy === u.id}>
                {busy === u.id ? '處理中…' : '解除封鎖'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </SubSheet>
  )
}

/** 關於開發者: Designed by Joji (DbJ.), who designs and builds HOOPERALLY. */
export function AboutDevSheet({ onClose }: { onClose: () => void }) {
  return (
    <SubSheet title="關於開發者" onClose={onClose}>
      <div className="sg-dev">
        {/* the same pair as the 關於 page's footer */}
        <div className="hf-marks sg-dev-marks">
          <img className="hf-wordmark" src={wordmarkSvg} alt="HOOPERALLY." />
          <span className="hf-divider" aria-hidden />
          <img className="hf-credit" src={dbjSvg} alt="Designed by Joji presents" />
        </div>
        <p className="sg-dev-intro">HOOPERALLY. 由 Designed by Joji (DbJ.) 獨立設計與開發。</p>
        <a className="glass-chip sg-dev-ig" href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <rect x="3" y="3" width="18" height="18" rx="5" />
            <circle cx="12" cy="12" r="4.2" />
            <circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none" />
          </svg>
          關注 @jojicoltd
        </a>
        <p className="sg-dev-copy">© 2026 Designed by Joji. All Rights Reserved.</p>
      </div>
    </SubSheet>
  )
}

/** 動態島: a switch for each kind of Live Activity (球局倒數, 計分版). */
export function LiveActivitiesSheet({ onClose }: { onClose: () => void }) {
  const prefs = useLivePrefs()
  return (
    <SubSheet title="動態島" onClose={onClose}>
      <p className="sg-note">選擇要在動態島與鎖定畫面顯示哪些即時動態。</p>
      <div className="sg-live">
        {LIVE_KINDS.map(({ kind, label, hint }) => (
          <button
            key={kind}
            type="button"
            className="sg-item sg-live-item"
            role="switch"
            aria-checked={prefs[kind]}
            onClick={() => setLiveKind(kind, !prefs[kind])}
          >
            <span className="sg-live-text">
              {label}
              <small>{hint}</small>
            </span>
            <span className={'toggle' + (prefs[kind] ? ' on' : '')} aria-hidden><i /></span>
          </button>
        ))}
      </div>
    </SubSheet>
  )
}
