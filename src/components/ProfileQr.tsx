import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { profileUrl } from '../lib/returnTo'
import type { User } from '../types'

/** The QR code of a profile link, as a data URL. null while it's being made. */
function useQr(url: string, dark: string, light: string): string | null {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    QRCode.toDataURL(url, { margin: 0, width: 480, errorCorrectionLevel: 'M', color: { dark, light } }).then(
      (d) => { if (live) setSrc(d) },
      () => {},
    )
    return () => { live = false }
  }, [url, dark, light])
  return src
}

/**
 * The QR code in the player card's top-right corner (white on a dark glass box), linking to the profile.
 * It's small on a phone, so a tap shows it big, black on white, for someone else to scan.
 */
export function ProfileQr({ user }: { user: User }) {
  const url = profileUrl(user.id)
  const small = useQr(url, '#ffffffff', '#00000000')
  const [open, setOpen] = useState(false)

  return (
    <>
      <button type="button" className="me-qr" onClick={() => setOpen(true)} aria-label="放大 HOOPER 檔案 QR code">
        {small && <img src={small} alt="" />}
      </button>
      {open && <BigQr user={user} url={url} onClose={() => setOpen(false)} />}
    </>
  )
}

function BigQr({ user, url, onClose }: { user: User; url: string; onClose: () => void }) {
  const big = useQr(url, '#161616ff', '#ffffffff')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="out-backdrop" onClick={onClose}>
      <div className="out-menu qr-big" role="dialog" aria-modal="true" aria-labelledby="qr-title" onClick={(e) => e.stopPropagation()}>
        <h3 id="qr-title">{user.displayName}</h3>
        {user.handle && <p className="qr-big-handle">@{user.handle}</p>}
        <div className="qr-big-code">{big && <img src={big} alt={`${user.displayName} 的 HOOPER 檔案 QR code`} />}</div>
        <p className="qr-big-hint">掃描 QR code 查看 HOOPER 檔案</p>
        <button type="button" onClick={onClose}>關閉</button>
      </div>
    </div>
  )
}
