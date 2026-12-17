import { useState } from 'react'
import type { ReactNode } from 'react'
import { installPlatform, promptInstall, useInstallState } from '../lib/install'
import { IconClose, IconMore, IconPlusSquare, IconShareIOS } from './Icons'

const KEY = 'hooperally.installHint.closed'

function closedBefore(): boolean {
  try {
    return Boolean(localStorage.getItem(KEY))
  } catch {
    return false // private mode without storage: still show it
  }
}

/**
 * Top of Home: how to put HOOPERALLY. on the phone's home screen, so it opens full screen like an app
 * and can get message notifications. iPhone: Share → 加入主畫面. Android: a one-tap 安裝 button where the
 * browser allows it, otherwise ⋮ → 加到主畫面. The × hides it for good.
 */
export function InstallHint() {
  const [platform] = useState(installPlatform)
  const [open, setOpen] = useState(() => !closedBefore())
  const { canPrompt, installed } = useInstallState()
  if (!platform || !open || installed) return null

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
      {platform === 'android' && canPrompt ? (
        <button type="button" className="btn btn-primary ih-install" onClick={() => promptInstall()}>
          加到主畫面
        </button>
      ) : (
        <ol className="ih-steps">
          {platform === 'ios' ? (
            <>
              <Step n={1} text="點瀏覽器的「分享」" icon={<IconShareIOS className="ih-icon" width={20} height={20} />} />
              <Step n={2} text="選「加入主畫面」" icon={<IconPlusSquare className="ih-icon" width={20} height={20} />} />
            </>
          ) : (
            <>
              <Step n={1} text="點瀏覽器右上角的選單" icon={<IconMore className="ih-icon ih-icon-v" width={20} height={20} />} />
              <Step n={2} text="選「加到主畫面」或「安裝應用程式」" icon={<IconPlusSquare className="ih-icon" width={20} height={20} />} />
            </>
          )}
        </ol>
      )}
    </section>
  )
}

function Step({ n, text, icon }: { n: number; text: string; icon: ReactNode }) {
  return (
    <li>
      <span className="ih-num">{n}</span>
      <span>{text}</span>
      {icon}
    </li>
  )
}
