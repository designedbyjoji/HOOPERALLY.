import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMe } from '../lib/store'
import { useUI } from './ui'

/** BarcodeDetector (Chrome on Android): not in TypeScript's DOM types yet, and not in Safari at all. */
type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> }
declare global {
  interface Window { BarcodeDetector?: new (opts: { formats: string[] }) => Detector }
}

/** Where a scanned HOOPERALLY. link leads in the app: a player's profile or a game. null for anything else. */
function appPath(text: string): string | null {
  const m = text.match(/#\/(user|game)\/([A-Za-z0-9_-]+)/)
  return m ? `/${m[1]}/${m[2]}` : null
}

/**
 * 掃描 QR code: the back camera, full screen. Scanning another player's HOOPER 檔案 opens their profile,
 * where 加入好友 is one tap; a game's QR code opens the game.
 * Decoding: the phone's own BarcodeDetector where there is one, else jsQR (loaded only when needed).
 */
export function QrScanner({ onClose }: { onClose: () => void }) {
  const me = useMe()
  const nav = useNavigate()
  const { toast } = useUI()
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer = 0
    let live = true
    let lastWrong = ''

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('這個瀏覽器無法使用相機。請改用 Safari 或 Chrome 開啟 HOOPERALLY.')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      } catch (e) {
        const name = (e as Error).name
        setError(name === 'NotAllowedError' ? '請允許 HOOPERALLY. 使用相機，才能掃描 QR code' : '無法開啟相機')
        return
      }
      if (!live) return stream.getTracks().forEach((t) => t.stop())
      const video = videoRef.current!
      video.srcObject = stream
      await video.play().catch(() => {})

      const detector = window.BarcodeDetector ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null
      const jsQR = detector ? null : (await import('jsqr')).default
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!

      const read = async (): Promise<string | null> => {
        if (video.readyState < 2 || !video.videoWidth) return null
        if (detector) return (await detector.detect(video))[0]?.rawValue ?? null
        // jsQR on a smaller copy of the frame: plenty for a QR code held up to the camera, and quick.
        // attemptBoth: the player card and the story draw theirs white on dark.
        const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight))
        canvas.width = Math.round(video.videoWidth * scale)
        canvas.height = Math.round(video.videoHeight * scale)
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
        return jsQR!(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data ?? null
      }

      const tick = async () => {
        if (!live) return
        const text = await read().catch(() => null)
        if (!live) return
        if (text) {
          const path = appPath(text)
          if (path === `/user/${me.id}`) {
            if (lastWrong !== text) toast('這是你自己的 QR code')
            lastWrong = text
          } else if (path) {
            onClose()
            nav(path)
            return
          } else if (lastWrong !== text) {
            lastWrong = text
            toast('這不是 HOOPERALLY. 的 QR code')
          }
        }
        timer = window.setTimeout(tick, 180)
      }
      tick()
    }
    start()

    return () => {
      live = false
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [me.id, nav, onClose, toast])

  return (
    <div className="qr-scan" role="dialog" aria-modal="true" aria-label="掃描 QR code">
      <video ref={videoRef} className="qr-scan-video" playsInline muted autoPlay />
      <div className="qr-scan-frame" aria-hidden />
      <p className="qr-scan-hint">{error || '對準球友的 HOOPER 檔案 QR code'}</p>
      <button type="button" className="qr-scan-close" onClick={onClose}>取消</button>
    </div>
  )
}

/** The scan button's icon: four corners and a line across. */
export const IconScan = () => (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M3 12h18" />
  </svg>
)
