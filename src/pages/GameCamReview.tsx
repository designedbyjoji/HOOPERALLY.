import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { useUI } from '../components/ui'
import { Bounce } from '../components/Loader'
import {
  HIGHLIGHT_AFTER, HIGHLIGHT_BEFORE, IG_STORY_MAX, clipSrc, clipToIgStory, cutClip, hasGameClip, removeClip,
  saveToPhotos, shareClip, storyClip, toNativeClip, trimClip,
} from '../lib/gameClip'
import type { NativeClip } from '../lib/gameClip'
import { renderHighlightBackdrop } from '../lib/highlightStory'
import { releaseVideo } from '../lib/media'
import type { StoryNames } from '../lib/highlightStory'
import type { Range } from '../lib/gameEdit'

/** A finished 賽事錄影. */
export interface Clip {
  blob: Blob
  url: string
  type: string
  ext: string
  name: string
  saved: boolean
  /** left over from a visit that ended without saving */
  recovered: boolean
  /** 精華: moments marked while recording, seconds in */
  marks: number[]
  /** a video from the library (匯入), already a file in the app: no recording to send over */
  native?: NativeClip
  /** recorded by the app's own camera: already a file in the app */
  file?: NativeClip
  /** 匯入's 精華, each with its own start and end (in place of `marks`) */
  ranges?: Range[]
}

const mmss = (t: number) => {
  const s = Math.max(0, Math.floor(t))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const p = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`
}

/**
 * 比賽錄影, once recording stops. In the app: 存到相簿 in one tap, 剪片段 with iOS's own trimmer,
 * each 精華 as a short clip, and 分享到… (Instagram 限時動態, the phone's share menu). In a browser:
 * 儲存／分享 through the browser as before, and the 精華 jump the video to their moment.
 */
export function ClipReview({ clip, names, onSave, onSaved, onClose, onDiscard, cutPart, paintOver, size }: {
  clip: Clip
  /** the SCOREBUG's game and team names, for the 限時動態 */
  names: StoryNames
  /** the browser's way: the share menu, or a download */
  onSave: () => void
  /** saved or shared somewhere: closing no longer asks to delete it */
  onSaved: () => void
  onClose: () => void
  onDiscard: () => void
  /** how a 精華 (or 匯入's whole video) is cut out with the scorebug laid over it; a plain cut otherwise */
  cutPart?: (whole: NativeClip, r: Range, onProgress?: (done: number) => void) => Promise<NativeClip>
  /** 匯入 with the scorebug: paints it (and the brand mark) over the preview for moment `t`, on a clear w × h canvas */
  paintOver?: (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => void
  /** the video's picture size, for laying `paintOver` exactly on it */
  size?: { width: number; height: number }
}) {
  const { toast } = useUI()
  const imported = !!clip.native
  const ranges: Range[] = clip.ranges ?? clip.marks.map((at) => ({ start: Math.max(0, at - HIGHLIGHT_BEFORE), end: at + HIGHLIGHT_AFTER }))
  const videoRef = useRef<HTMLVideoElement>(null)
  // every player this showed, let go of when it closes (the phone's video decoder with them)
  const players = useRef(new Set<HTMLVideoElement>())
  const player = (el: HTMLVideoElement | null) => {
    videoRef.current = el
    if (el) players.current.add(el)
  }
  useEffect(() => () => players.current.forEach((v) => releaseVideo(v)), [])
  // the recording as a file in the app (rewrapped to play smoothly), made as soon as this opens
  const native = useRef<Promise<NativeClip> | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  // that file, once ready: what the preview plays in the app (the browser's copy is choppy there)
  const [ready, setReady] = useState<NativeClip | null>(null)
  const [nativeFailed, setNativeFailed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [sharing, setSharing] = useState<{ clip: NativeClip; title: string } | null>(null)
  // 精華: folded away at first, so the sheet stays short however many were marked
  const [hlOpen, setHlOpen] = useState(imported)
  // every file made in the app, removed when this closes
  const made = useRef<NativeClip[]>([])
  const cuts = useRef(new Map<number, NativeClip>())
  // the 限時動態's backdrop: drawn once, the first time it's wanted
  const backdrop = useRef<Promise<string> | null>(null)
  const storyBackdrop = () => {
    backdrop.current ??= renderHighlightBackdrop(names).catch((e) => {
      backdrop.current = null
      throw e
    })
    return backdrop.current
  }

  useEffect(() => () => { for (const c of made.current) void removeClip(c) }, [])

  // the scorebug over the preview, following the video, as it will be in the 精華
  const overRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = overRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx || !paintOver || !size) return
    const k = Math.min(1, 1280 / Math.max(size.width, size.height))
    c.width = Math.round(size.width * k)
    c.height = Math.round(size.height * k)
    let raf = 0
    let last = 0
    const frame = (now = performance.now()) => {
      raf = requestAnimationFrame(frame)
      if (now - last < 1000 / 30 - 4) return
      last = now
      paintOver(ctx, c.width, c.height, videoRef.current?.currentTime ?? 0)
    }
    frame()
    return () => cancelAnimationFrame(raf)
  }, [paintOver, size])

  const keep = (c: NativeClip) => {
    made.current.push(c)
    return c
  }

  const whole = (): Promise<NativeClip> => {
    if (clip.native) return Promise.resolve(clip.native)
    if (clip.file) return Promise.resolve(clip.file)
    native.current ??= (async () => {
      setProgress(0)
      try {
        return keep(await toNativeClip(clip.blob, clip.ext, setProgress))
      } finally {
        setProgress(null)
      }
    })().catch((e) => {
      native.current = null
      throw e
    })
    return native.current
  }

  // in the app: straight away, so the preview plays smoothly and every action after is instant
  useEffect(() => {
    if (!hasGameClip || clip.native || clip.file) return
    let live = true
    whole().then((c) => live && setReady(c), () => live && setNativeFailed(true))
    return () => { live = false }
    // once per recording
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip])

  /** one thing at a time; errors become a toast */
  const run = async (label: string, fn: () => Promise<void>) => {
    if (busy) return
    setBusy(label)
    try {
      await fn()
    } catch (e) {
      const msg = (e as { message?: string; code?: string })
      toast(msg.code === 'denied' ? '請到「設定」允許 HOOPERALLY. 把影片存進照片' : msg.message || '出了點問題，請再試一次')
    } finally {
      setBusy(null)
    }
  }

  const toPhotos = () => run('photos', async () => {
    await saveToPhotos(await whole())
    onSaved()
    toast('已存到相簿')
  })

  const trim = () => run('trim', async () => {
    const part = await trimClip(await whole())
    if (part) setSharing({ clip: keep(part), title: '分享片段' })
  })

  const shareWhole = () => run('whole', async () => {
    const r = await shareClip(await whole())
    if (r.completed) onSaved()
  })

  /** the 精華 as a clip of its own, cut once */
  const part = async (i: number) => {
    let c = cuts.current.get(i)
    if (!c) {
      const r = ranges[i]
      const src = await whole()
      c = keep(await (cutPart ? cutPart(src, r) : cutClip(src, r.start, r.end)))
      cuts.current.set(i, c)
    }
    return c
  }

  const highlight = (i: number) => run(`hl${i}`, async () => {
    setSharing({ clip: await part(i), title: `精華 ${i + 1}` })
  })

  // 匯入: the whole video as it was brought in, with the scorebug over it if it has one (made once)
  const [making, setMaking] = useState<number | null>(null)
  const wholeMade = useRef<NativeClip | null>(null)
  const exportWhole = () => run('export', async () => {
    const src = clip.native
    if (!src) return
    if (!wholeMade.current) {
      if (cutPart) {
        setMaking(0)
        try {
          wholeMade.current = keep(await cutPart(src, { start: 0, end: src.duration }, setMaking))
        } finally {
          setMaking(null)
        }
      } else wholeMade.current = src
    }
    setSharing({ clip: wholeMade.current, title: '完整影片' })
  })

  // 匯入: every 精華 into the library, one after another
  const [allDone, setAllDone] = useState(0)
  const allToPhotos = () => run('all', async () => {
    for (let i = 0; i < ranges.length; i++) {
      setAllDone(i)
      await saveToPhotos(await part(i))
    }
    onSaved()
    toast(`${ranges.length} 個精華已存到相簿`)
  })

  const play = (i: number) => {
    const v = videoRef.current
    if (!v) return
    v.currentTime = ranges[i].start
    void v.play().catch(() => {})
  }

  const shareable = typeof navigator !== 'undefined' && !!navigator.canShare
  // the app plays its own rewrapped file; the browser (or the app if that failed) the recording itself
  const src = clip.native ? clipSrc(clip.native) : clip.file ? clipSrc(clip.file) : hasGameClip && !nativeFailed ? (ready ? clipSrc(ready) : null) : clip.url

  return (
    <div className="sheet-backdrop gc-review-backdrop" onClick={imported ? onClose : onDiscard}>
      <div className="sheet cb-review gc-review" role="dialog" aria-modal="true" aria-labelledby="gc-review-title" onClick={(e) => e.stopPropagation()}>
        {/* stays put; what's under it scrolls */}
        <div className="gc-review-top">
          <h2 id="gc-review-title">{imported ? '輸出影片' : clip.recovered ? '上次沒存的比賽錄影' : '比賽錄影'}</h2>
          {src && paintOver && size ? (
            <>
              <div className="gc-review-frame" style={{ ['--ar' as string]: `${size.width} / ${size.height}`, ['--arn' as string]: size.width / size.height }}>
                {/* no player of the phone's own: its full screen would show the video without the scorebug */}
                <video
                  ref={player}
                  className="cb-review-video"
                  src={src}
                  playsInline
                  preload="metadata"
                  disablePictureInPicture
                  onClick={(e) => (e.currentTarget.paused ? void e.currentTarget.play().catch(() => {}) : e.currentTarget.pause())}
                />
                <canvas ref={overRef} aria-hidden />
              </div>
              <PreviewControls videoRef={videoRef} />
            </>
          ) : src ? (
            <video ref={player} className="cb-review-video" src={src} controls playsInline preload="metadata" />
          ) : (
            <div className="cb-review-video gc-review-wait" role="status">
              <Bounce /> 處理影片中{progress !== null ? ` ${Math.round(progress * 100)}%` : ''}
            </div>
          )}
        </div>

        <div className="gc-review-scroll">
          {imported ? (
            <>
              <button className="btn btn-primary btn-block" onClick={exportWhole} disabled={!!busy}>
                {busy === 'export' ? <><Bounce />輸出中{making ? ` ${Math.round(making * 100)}%` : ''}</> : cutPart ? '輸出完整影片（含 SCOREBUG）' : '輸出完整影片'}
              </button>
              {ranges.length > 0 ? (
                <button className="btn btn-ghost btn-block" onClick={allToPhotos} disabled={!!busy}>
                  {busy === 'all' ? <><Bounce />存到相簿中 {allDone + 1}/{ranges.length}</> : ranges.length > 1 ? `${ranges.length} 個精華全部存到相簿` : '精華存到相簿'}
                </button>
              ) : (
                <p className="cb-review-hint">如需剪輯精華，請於影片播放時按「精華」標記。</p>
              )}
            </>
          ) : hasGameClip ? (
            <>
              <button className="btn btn-primary btn-block" onClick={toPhotos} disabled={!!busy}>
                {busy === 'photos' ? <><Bounce />存到相簿中</> : clip.saved ? '再存一次到相簿' : '存到相簿'}
              </button>
              <div className="btn-pair">
                <button className="btn btn-ghost" onClick={trim} disabled={!!busy}>{busy === 'trim' ? <><Bounce />剪輯中</> : '剪片段分享'}</button>
                <button className="btn btn-ghost" onClick={shareWhole} disabled={!!busy}>{busy === 'whole' ? <><Bounce />開啟中</> : '分享整段…'}</button>
              </div>
            </>
          ) : (
            <button className="btn btn-primary btn-block" onClick={onSave}>
              {clip.saved ? '再存／分享一次' : shareable ? '儲存／分享' : '下載影片'}
            </button>
          )}

          {ranges.length > 0 && (
            <section className={'gc-hl' + (hlOpen ? ' open' : '')} aria-label="精華片段">
              <button type="button" className="gc-hl-head" onClick={() => setHlOpen((o) => !o)} aria-expanded={hlOpen}>
                <b>精華片段</b>
                <small>{imported ? `${ranges.length} 個` : `${ranges.length} 個・每個是標記前 ${HIGHLIGHT_BEFORE} 秒到後 ${HIGHLIGHT_AFTER} 秒`}</small>
                <svg width={14} height={9} viewBox="0 0 14 9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m1 1.5 6 6 6-6" /></svg>
              </button>
              {/* always there, so opening and closing can slide */}
              <div className="gc-hl-body" inert={!hlOpen}>
                <div>
                  <ul>
                    {ranges.map((r, i) => (
                      <li key={i}>
                        <button type="button" className="gc-hl-play" onClick={() => play(i)} aria-label={`播放精華 ${i + 1}`}>
                          <svg width={14} height={16} viewBox="0 0 14 16" aria-hidden><path d="M1 1.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 1 1.5Z" fill="currentColor" /></svg>
                        </button>
                        <span className="gc-hl-name">精華 {i + 1}</span>
                        <span className="gc-hl-time">{imported ? `${mmss(r.start)}–${mmss(r.end)}` : mmss(r.end - HIGHLIGHT_AFTER)}</span>
                        {hasGameClip && (
                          <button type="button" className="glass-chip gc-hl-share" onClick={() => highlight(i)} disabled={!!busy}>
                            {busy === `hl${i}` ? <Bounce /> : '分享'}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {!hasGameClip && <p className="cb-review-hint gc-hl-note">在 HOOPERALLY. App 裡可以把精華剪成短片，直接發 Instagram 限動。</p>}
                </div>
              </div>
            </section>
          )}

          <button className="btn btn-ghost btn-block" onClick={clip.saved || imported ? onClose : onDiscard} disabled={!!busy}>
            {imported ? '繼續編輯' : clip.saved ? '完成' : '刪除'}
          </button>
        </div>
      </div>

      {sharing && (
        <ClipShareMenu
          clip={sharing.clip}
          title={sharing.title}
          onKeep={keep}
          backdrop={storyBackdrop}
          onSaved={onSaved}
          onClose={() => setSharing(null)}
        />
      )}
    </div>
  )
}

/**
 * Play / pause and a scrubber for the preview with the scorebug over it, in place of the phone's own
 * player, whose full screen would show the video without the scorebug.
 */
function PreviewControls({ videoRef }: { videoRef: RefObject<HTMLVideoElement | null> }) {
  const [t, setT] = useState(0)
  const [d, setD] = useState(0)
  const [on, setOn] = useState(false)
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    const time = () => setT(v.currentTime)
    const meta = () => setD(Number.isFinite(v.duration) ? v.duration : 0)
    const play = () => setOn(true)
    const pause = () => setOn(false)
    const evs: [string, () => void][] = [
      ['timeupdate', time], ['seeked', time], ['loadedmetadata', meta], ['durationchange', meta],
      ['play', play], ['pause', pause], ['ended', pause],
    ]
    meta()
    evs.forEach(([e, f]) => v.addEventListener(e, f))
    return () => evs.forEach(([e, f]) => v.removeEventListener(e, f))
  }, [videoRef])
  const toggle = () => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) void v.play().catch(() => {})
    else v.pause()
  }
  return (
    <div className="gc-pv-bar">
      <button type="button" onClick={toggle} aria-label={on ? '暫停' : '播放'}>
        {on ? (
          <svg width={12} height={14} viewBox="0 0 12 14" aria-hidden><rect x="1" y="1" width="3.5" height="12" rx="1" fill="currentColor" /><rect x="7.5" y="1" width="3.5" height="12" rx="1" fill="currentColor" /></svg>
        ) : (
          <svg width={12} height={14} viewBox="0 0 14 16" aria-hidden><path d="M1 1.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 1 1.5Z" fill="currentColor" /></svg>
        )}
      </button>
      <input
        type="range"
        min={0}
        max={d || 0}
        step={0.01}
        value={Math.min(t, d || 0)}
        onChange={(e) => {
          const v = videoRef.current
          const to = Number(e.target.value)
          if (v) v.currentTime = to
          setT(to)
        }}
        aria-label="播放位置"
      />
      <span>{mmss(t)} / {mmss(d)}</span>
    </div>
  )
}

/**
 * A short clip (a 精華 or a trimmed part): Instagram 限時動態 (trimmed again to 20 s if longer, and set
 * upright in the story look), 存到相簿, or the phone's share menu (LINE, Instagram Reels / 貼文…).
 */
function ClipShareMenu({ clip, title, onKeep, backdrop, onSaved, onClose }: {
  clip: NativeClip
  title: string
  onKeep: (c: NativeClip) => NativeClip
  backdrop: () => Promise<string>
  onSaved: () => void
  onClose: () => void
}) {
  const { toast } = useUI()
  const [busy, setBusy] = useState<string | null>(null)
  const long = clip.duration > IG_STORY_MAX + 0.5
  const videoRef = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = videoRef.current
    return () => releaseVideo(v)
  }, [])
  // the upright story made from this clip, kept for a second try
  const upright = useRef<NativeClip | null>(null)

  const run = async (label: string, fn: () => Promise<void>) => {
    if (busy) return
    setBusy(label)
    try {
      await fn()
    } catch (e) {
      const msg = (e as { message?: string; code?: string })
      toast(msg.code === 'denied' ? '請到「設定」允許 HOOPERALLY. 把影片存進照片' : msg.message || '出了點問題，請再試一次')
    } finally {
      setBusy(null)
    }
  }

  const toStory = () => run('story', async () => {
    if (!upright.current) {
      let c = clip
      if (long) {
        const part = await trimClip(clip, IG_STORY_MAX)
        if (!part) return
        c = onKeep(part)
      }
      upright.current = onKeep(await storyClip(c, await backdrop()))
    }
    if (!(await clipToIgStory(upright.current))) return toast('這支手機沒有安裝 Instagram')
    onSaved()
    onClose()
  })
  const toPhotos = () => run('photos', async () => {
    await saveToPhotos(clip)
    onSaved()
    toast('已存到相簿')
    onClose()
  })
  const toSystem = () => run('system', async () => {
    const r = await shareClip(clip)
    if (r.completed) {
      onSaved()
      onClose()
    }
  })

  return (
    <div className="out-backdrop" onClick={(e) => { e.stopPropagation(); if (!busy) onClose() }}>
      <div className="out-menu gc-clip-menu" role="dialog" aria-modal="true" aria-labelledby="gc-clip-title" onClick={(e) => e.stopPropagation()}>
        <h3 id="gc-clip-title">{title}<small>{Math.round(clip.duration)} 秒</small></h3>
        <video ref={videoRef} className="gc-clip-video" src={clipSrc(clip)} controls playsInline autoPlay muted loop />
        <button type="button" onClick={toStory} disabled={!!busy}>
          {busy === 'story' ? <><Bounce />製作限動影片中</> : long ? `Instagram 限時動態（剪成 ${IG_STORY_MAX} 秒）` : 'Instagram 限時動態'}
        </button>
        <button type="button" onClick={toPhotos} disabled={!!busy}>{busy === 'photos' ? <><Bounce />存到相簿中</> : '存到相簿'}</button>
        <button type="button" onClick={toSystem} disabled={!!busy}>分享到…</button>
        <button type="button" onClick={onClose} disabled={!!busy}>取消</button>
      </div>
    </div>
  )
}
