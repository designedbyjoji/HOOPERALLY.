import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { markGuideHintSeen } from '../lib/guides'
import { showsTabBar } from '../lib/tabBar'
import { PromptCard } from './RatingPrompts'

/** The first time in the app: says 使用說明 is there, and where to find it later. `onDone` once answered. */
export function GuideHint({ onDone }: { onDone: () => void }) {
  const { pathname } = useLocation()
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  const onTab = showsTabBar(pathname)

  // a moment after the page settles, as the other cards the app puts up by itself (RatingPrompts)
  useEffect(() => {
    if (open || !onTab) return
    const t = window.setTimeout(() => setOpen(true), 1200)
    return () => clearTimeout(t)
  }, [open, onTab])

  // opened 使用說明 before the card came up: nothing left to tell
  useEffect(() => {
    if (pathname !== '/guide') return
    markGuideHintSeen()
    onDone()
  }, [pathname, onDone])

  if (!open) return null
  const close = () => {
    markGuideHintSeen()
    onDone()
  }
  return (
    <PromptCard title="使用說明" onClose={close} className="rp-app gd-hint">
      <div className="rp-body">
        <p className="rp-lead">第一次使用 HOOPERALLY. 嗎？</p>
        <p className="rp-sub">每項功能都有一支短片，示範操作方式。<br />之後可以在「設定與動態」再次觀看。</p>
        <div className="btn-pair gd-hint-btns">
          <button type="button" className="btn btn-ghost" onClick={close}>稍後再說</button>
          <button type="button" className="btn btn-primary" onClick={() => { close(); nav('/guide') }}>立即觀看</button>
        </div>
      </div>
    </PromptCard>
  )
}
