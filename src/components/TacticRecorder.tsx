import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useUI } from './ui'
import { inAppBrowser } from '../lib/auth'
import { canRecord, drawScene, frameSize, pickVideoType } from '../lib/tacticVideo'
import type { Scene } from '../lib/tacticVideo'

/**
 * 錄影 for 戰術版: draws the board onto a hidden canvas every frame and records it with the
 * microphone. After a 3-2-1 the coach moves pieces and draws as usual while talking; on stop the clip
 * is shown with 儲存／分享, which opens the phone's share sheet (iPhone: 儲存影片 → 照片; or straight
 * to a LINE group). Where the share sheet can't take files, the video is downloaded instead.
 */

const MAX_SECONDS = 180

type Phase = 'idle' | 'arming' | 'countdown' | 'recording' | 'review'

interface Clip {
  blob: Blob
  url: string
  type: string
  ext: string
  saved: boolean
}

export interface Recording {
  phase: Phase
  count: number
  seconds: number
  clip: Clip | null
  start: () => void
  stop: () => void
  cancelCountdown: () => void
  save: () => void
  discard: () => Promise<boolean>
  redo: () => void
}

export function useTacticRecording(getScene: () => Scene, wide: boolean): Recording {
  const { confirm, toast } = useUI()
  const [phase, setPhase] = useState<Phase>('idle')
  const [count, setCount] = useState(3)
  const [seconds, setSeconds] = useState(0)
  const [clip, setClip] = useState<Clip | null>(null)

  const sceneRef = useRef(getScene)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const mic = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const raf = useRef(0)
  const timers = useRef<number[]>([])
  const clipRef = useRef<Clip | null>(null)
  const phaseRef = useRef(phase)
  // the drawing loop and handlers read the latest of these
  useLayoutEffect(() => {
    sceneRef.current = getScene
    clipRef.current = clip
    phaseRef.current = phase
  })

  /** Stops drawing and releases the microphone and canvas (not the finished clip). */
  const teardown = useCallback(() => {
    cancelAnimationFrame(raf.current)
    timers.current.forEach((t) => clearTimeout(t))
    timers.current = []
    mic.current?.getTracks().forEach((t) => t.stop())
    mic.current = null
    canvas.current?.remove()
    canvas.current = null
  }, [])

  const stop = useCallback(() => {
    const r = recorder.current
    if (r && r.state !== 'inactive') r.stop()
  }, [])

  // leaving the page mid-recording ends it; closing the page throws everything away
  useEffect(() => {
    const hidden = () => document.hidden && stop()
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [stop])
  useEffect(
    () => () => {
      const r = recorder.current
      if (r) {
        r.onstop = null
        if (r.state !== 'inactive') r.stop()
      }
      teardown()
      if (clipRef.current) URL.revokeObjectURL(clipRef.current.url)
    },
    [teardown],
  )

  const begin = () => {
    const c = canvas.current
    if (!c) return
    const stream = c.captureStream(30)
    mic.current?.getAudioTracks().forEach((t) => stream.addTrack(t))
    const type = pickVideoType()
    let r: MediaRecorder
    try {
      r = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 3_000_000, audioBitsPerSecond: 128_000 })
    } catch {
      teardown()
      setPhase('idle')
      toast('這個瀏覽器無法錄影')
      return
    }
    const chunks: Blob[] = []
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    r.onstop = () => {
      recorder.current = null
      teardown()
      const mime = (r.mimeType || type || 'video/webm').split(';')[0]
      const blob = new Blob(chunks, { type: mime })
      if (!blob.size) {
        setPhase('idle')
        toast('錄影失敗，請再試一次')
        return
      }
      setClip({ blob, url: URL.createObjectURL(blob), type: mime, ext: mime.includes('mp4') ? 'mp4' : 'webm', saved: false })
      setPhase('review')
    }
    recorder.current = r
    r.start(1000)
    const t0 = performance.now()
    setSeconds(0)
    setPhase('recording')
    const tick = () => {
      const s = Math.floor((performance.now() - t0) / 1000)
      setSeconds(s)
      if (s >= MAX_SECONDS) return stop()
      timers.current.push(window.setTimeout(tick, 250))
    }
    tick()
  }

  const start = async () => {
    if (phaseRef.current !== 'idle') return
    const inApp = inAppBrowser()
    if (!canRecord()) {
      await confirm({
        title: '無法錄影',
        message: inApp ? '這個 App 的內建瀏覽器不支援錄影，請改用 Safari 或 Chrome 開啟 HOOPERALLY。' : '這個瀏覽器不支援錄影，請更新瀏覽器，或改用 Safari / Chrome。',
        confirmText: '知道了',
        alert: true,
      })
      return
    }
    setPhase('arming')
    try {
      mic.current = await getMic()
    } catch (e) {
      console.warn('[錄影] 麥克風', e)
      const go = await confirm({
        title: '無法使用麥克風',
        message: micProblem(e, inApp) + '\n\n要只錄畫面（沒有聲音）嗎？',
        confirmText: '只錄畫面',
      })
      if (!go) return setPhase('idle')
    }

    // the video keeps the court the way it lies now, even if the phone turns while recording
    const wideAtStart = wide
    const { w, h } = frameSize(wideAtStart)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    // kept in the page (some browsers send no frames from a detached canvas), but out of sight
    c.setAttribute('aria-hidden', 'true')
    c.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1'
    document.body.appendChild(c)
    canvas.current = c
    const ctx = c.getContext('2d')
    if (!ctx) {
      teardown()
      setPhase('idle')
      toast('這個瀏覽器無法錄影')
      return
    }
    const frame = () => {
      drawScene(ctx, sceneRef.current(), wideAtStart)
      raf.current = requestAnimationFrame(frame)
    }
    frame()

    setPhase('countdown')
    setCount(3)
    timers.current.push(window.setTimeout(() => setCount(2), 1000))
    timers.current.push(window.setTimeout(() => setCount(1), 2000))
    timers.current.push(window.setTimeout(begin, 3000))
  }

  const cancelCountdown = () => {
    teardown()
    setPhase('idle')
  }

  const dropClip = () => {
    if (clip) URL.revokeObjectURL(clip.url)
    setClip(null)
    setPhase('idle')
    phaseRef.current = 'idle'
  }

  const discard = async () => {
    if (clip && !clip.saved && !(await confirm({ title: '放棄這段錄影？', message: '放棄後錄影將永久刪除', confirmText: '放棄', danger: true }))) return false
    dropClip()
    return true
  }

  const redo = async () => {
    if (await discard()) {
      // the mic prompt and countdown start fresh
      void start()
    }
  }

  const save = () => {
    if (!clip) return
    const d = new Date()
    const p = (n: number) => String(n).padStart(2, '0')
    const name = `hooperally-play-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${clip.ext}`
    const file = new File([clip.blob], name, { type: clip.type })
    const mark = () => setClip((c) => (c ? { ...c, saved: true } : c))
    // straight from the tap: the share sheet needs the user's gesture
    if (navigator.canShare?.({ files: [file] })) {
      navigator.share({ files: [file] }).then(mark, (e: unknown) => {
        if ((e as Error)?.name !== 'AbortError') {
          download(clip.url, name)
          mark()
        }
      })
      return
    }
    download(clip.url, name)
    mark()
    toast('影片已下載')
  }

  return { phase, count, seconds, clip, start: () => void start(), stop, cancelCountdown, save, discard, redo: () => void redo() }
}

/** The microphone, cleaned up for speech; plain audio if the browser won't take those settings. */
async function getMic(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no mediaDevices'), { name: 'NoMediaDevices' })
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch (e) {
    const name = (e as Error)?.name
    if (name === 'NotAllowedError' || name === 'SecurityError') throw e
    return navigator.mediaDevices.getUserMedia({ audio: true })
  }
}

/** What went wrong with the microphone, and where to fix it. */
function micProblem(e: unknown, inApp: 'line' | 'other' | null): string {
  const name = (e as Error)?.name
  const ua = navigator.userAgent
  const iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  const safari = /Safari\//.test(ua) && !/Chrome|CriOS|FxiOS|Edg/.test(ua)
  if (inApp === 'line') return 'LINE 內建瀏覽器不允許錄音，請改用 Safari 或 Chrome 開啟 HOOPERALLY。'
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    if (iOS) return '麥克風權限被拒絕。\n請到 iPhone「設定 › App › Safari › 麥克風」改成「詢問」或「允許」，再重新整理頁面。'
    if (safari) return '麥克風權限被拒絕。\n請到 Safari「設定 › 網站 › 麥克風」把這個網站改成「允許」；也請確認 Mac「系統設定 › 隱私權與安全性 › 麥克風」有打開 Safari。'
    return '麥克風權限被拒絕。\n請點網址列左邊的圖示允許麥克風，再試一次。'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return '找不到麥克風，請確認裝置有麥克風（或已接上耳機麥克風）。'
  if (name === 'NotReadableError' || name === 'AbortError') return '麥克風正被其他 App 使用（例如通話或視訊會議），請先關掉再試。'
  if (name === 'NoMediaDevices') return '這個網址無法使用麥克風（需要 https 連線）。'
  return `麥克風無法啟動（${name || '未知錯誤'}）。`
}

function download(url: string, name: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** The record / stop button, at the end of the 畫筆 pill. */
export function RecordButton({ rec }: { rec: Recording }) {
  const live = rec.phase === 'recording'
  return (
    <button
      className={'cb-rec' + (live ? ' live' : '')}
      onClick={live ? rec.stop : rec.start}
      disabled={rec.phase === 'arming' || rec.phase === 'countdown'}
      aria-label={live ? `停止錄影（${mmss(rec.seconds)}）` : '錄影（含錄音）'}
      title={live ? '停止錄影' : '錄影'}
    >
      <span className="cb-rec-dot" aria-hidden />
      {live && <span className="cb-rec-time">{mmss(rec.seconds)}</span>}
    </button>
  )
}

/** The 3-2-1 before recording, the red frame while it runs, and the finished clip. */
export function RecordLayers({ rec }: { rec: Recording }) {
  const shareable = typeof navigator !== 'undefined' && !!navigator.canShare
  return (
    <>
      {rec.phase === 'countdown' && (
        <div className="cb-countdown" onClick={rec.cancelCountdown} role="status" aria-live="assertive">
          <span key={rec.count} className="cb-countdown-n">{rec.count}</span>
          <span className="cb-countdown-hint">準備開始錄影・點一下取消</span>
        </div>
      )}
      {/* a red frame round the screen while recording */}
      {rec.phase === 'recording' && <div className="cb-rec-frame" aria-hidden />}
      {rec.phase === 'review' && rec.clip && (
        <div className="sheet-backdrop" onClick={() => void rec.discard()}>
          <div className="sheet cb-review" role="dialog" aria-modal="true" aria-labelledby="cb-review-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="cb-review-title">戰術錄影</h2>
            <video className="cb-review-video" src={rec.clip.url} controls playsInline preload="metadata" />
            {shareable && rec.clip.ext === 'mp4' && <p className="cb-review-hint">在分享選單選「儲存影片」就會存進照片，也可以直接傳到 LINE 群組。</p>}
            <button className="btn btn-primary btn-block" onClick={rec.save}>
              {rec.clip.saved ? '再存／分享一次' : shareable ? '儲存／分享' : '下載影片'}
            </button>
            <div className="btn-pair">
              <button className="btn btn-ghost" onClick={rec.redo}>重錄</button>
              <button className="btn btn-ghost" onClick={() => void rec.discard()}>{rec.clip.saved ? '完成' : '刪除'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
