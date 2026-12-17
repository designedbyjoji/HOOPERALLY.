import { useState } from 'react'
import { inAppBrowser } from '../lib/auth'
import { isIOS, isStandalone } from '../lib/push'
import { IconClose, IconPlusSquare, IconShareIOS } from './Icons'

const KEY = 'hooperally.installHint.closed'

/** Shown only on an iPhone / iPad browser that isn't already the home-screen app, until it's closed. */
function shouldShow(): boolean {
  try {
    if (localStorage.getItem(KEY)) return false
  } catch {
    // private mode without storage: still show it
  }
  return isIOS() && !isStandalone() && !inAppBrowser()
}

/**
 * Top of Home: how to put HOOPERALLY. on the iPhone home screen (Share → 加入主畫面),
 * so it opens full screen like an app and can get message notifications. The × hides it for good.
 */
export function InstallHint() {
  const [open, setOpen] = useState(shouldShow)
  if (!open) return null

  const close = () => {
    try {
      localStorage.setItem(KEY, String(Date.now()))
    } catch {
      // nothing to remember it in; it just closes for now
    }
    setOpen(false)
  }

  return (
    <section className="install-hint" aria-label="加入主畫面">
      <button type="button" className="ih-close" onClick={close} aria-label="關閉，不再顯示">
        <IconClose width={18} height={18} />
      </button>
      <h3 className="ih-title">把球聚放到主畫面</h3>
      <p className="ih-sub">像 App 一樣全螢幕開啟，還能收到訊息通知。</p>
      <ol className="ih-steps">
        <li>
          <span className="ih-num">1</span>
          <span>點瀏覽器的「分享」</span>
          <IconShareIOS className="ih-icon" width={20} height={20} />
        </li>
        <li>
          <span className="ih-num">2</span>
          <span>選「加入主畫面」</span>
          <IconPlusSquare className="ih-icon" width={20} height={20} />
        </li>
      </ol>
    </section>
  )
}
