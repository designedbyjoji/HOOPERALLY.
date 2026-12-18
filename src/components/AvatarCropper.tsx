import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'

/** Where the photo sits in the window: zoom 1 just covers it; x, y move its centre, in screen pixels. */
export type CropView = { zoom: number; x: number; y: number }

/** Longest side of the crop window on screen, in CSS pixels. */
const VIEW = 260
const MAX_ZOOM = 4

/**
 * 調整大頭貼: drag the photo to place it in the circle, and zoom with the slider,
 * the mouse wheel or two fingers. Resolves to a size×size JPEG data URL of what the circle shows.
 *
 * Also crops to a rectangle (球員卡生成器): `aspect` is the window's width / height, `size` then the
 * output's width. With `fit` the photo may be zoomed out until it all shows (a cut-out player on a
 * transparent background); with `keepAlpha` a photo that has see-through pixels comes back as a PNG.
 *
 * `file` may also be an image URL (the original kept from before), with `initial` the placement
 * `onDone` handed back then, so a photo can be adjusted again later; `startFit` starts zoomed out to the whole photo.
 */
export function AvatarCropper({ file, size = 320, aspect = 1, round = true, fit = false, keepAlpha = false, title = '調整大頭貼', initial, startFit = false, onDone, onCancel }: {
  file: File | string
  size?: number
  aspect?: number
  round?: boolean
  fit?: boolean
  keepAlpha?: boolean
  title?: string
  initial?: CropView
  startFit?: boolean
  onDone: (dataUrl: string, view: CropView) => void
  onCancel: () => void
}) {
  const viewW = aspect >= 1 ? VIEW : Math.round(Math.min(VIEW, 320 * aspect))
  const viewH = Math.round(viewW / aspect)
  const [src] = useState(() => (typeof file === 'string' ? file : URL.createObjectURL(file)))
  const imgRef = useRef<HTMLImageElement>(null)
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null)
  // zoom 1 = the photo just covers the circle; x, y = how far its centre is moved, in screen pixels
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ dist: number; zoom: number } | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)

  useEffect(() => () => {
    if (src.startsWith('blob:')) URL.revokeObjectURL(src)
  }, [src])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const cover = nat ? Math.max(viewW / nat.w, viewH / nat.h) : 1
  // zoom 1 covers the window; with `fit` it can go down to the whole photo showing
  const minZoom = nat && fit ? Math.min(viewW / nat.w, viewH / nat.h) / cover : 1

  /** Keep the photo covering the whole window (or, zoomed out past that, inside it). */
  const clamp = (v: { zoom: number; x: number; y: number }) => {
    if (!nat) return v
    const zoom = Math.min(MAX_ZOOM, Math.max(minZoom, v.zoom))
    const maxX = Math.abs(nat.w * cover * zoom - viewW) / 2
    const maxY = Math.abs(nat.h * cover * zoom - viewH) / 2
    return { zoom, x: Math.min(maxX, Math.max(-maxX, v.x)), y: Math.min(maxY, Math.max(-maxY, v.y)) }
  }
  // once the photo's size is known, put it back where it was left (or show all of it)
  useEffect(() => {
    if (!nat) return
    if (initial) setView(clamp(initial))
    else if (startFit) setView({ zoom: minZoom, x: 0, y: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nat])

  /** Zoom about the window's centre. */
  const zoomTo = (zoom: number) =>
    setView((v) => {
      const z = Math.min(MAX_ZOOM, Math.max(minZoom, zoom))
      return clamp({ zoom: z, x: (v.x * z) / v.zoom, y: (v.y * z) / v.zoom })
    })

  // The wheel listener must not be passive, so the page doesn't scroll while zooming.
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      setView((v) => {
        const z = Math.min(MAX_ZOOM, Math.max(minZoom, v.zoom * Math.exp(-e.deltaY / 400)))
        return clamp({ zoom: z, x: (v.x * z) / v.zoom, y: (v.y * z) / v.zoom })
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nat])

  const onPointerDown = (e: ReactPointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: view.zoom }
    }
  }
  const onPointerMove = (e: ReactPointerEvent) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    const next = { x: e.clientX, y: e.clientY }
    pointers.current.set(e.pointerId, next)
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()]
      zoomTo((pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.dist)
    } else if (pointers.current.size === 1) {
      setView((v) => clamp({ ...v, x: v.x + next.x - prev.x, y: v.y + next.y - prev.y }))
    }
  }
  const onPointerUp = (e: ReactPointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
  }
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const step = 10
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
    if (moves[e.key]) {
      e.preventDefault()
      const [dx, dy] = moves[e.key]
      setView((v) => clamp({ ...v, x: v.x + dx, y: v.y + dy }))
    } else if (e.key === '+' || e.key === '=') zoomTo(view.zoom * 1.1)
    else if (e.key === '-') zoomTo(view.zoom / 1.1)
  }

  const confirm = () => {
    const img = imgRef.current
    if (!img || !nat) return
    const k = size / viewW // output pixels per screen pixel
    const w = nat.w * cover * view.zoom
    const h = nat.h * cover * view.zoom
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = Math.round(viewH * k)
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, (viewW / 2 + view.x - w / 2) * k, (viewH / 2 + view.y - h / 2) * k, w * k, h * k)
    if (keepAlpha && hasAlpha(ctx, canvas.width, canvas.height)) return onDone(canvas.toDataURL('image/png'), view)
    // JPEG has no transparency: whatever the photo doesn't cover turns black, not see-through
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    onDone(canvas.toDataURL('image/jpeg', 0.85), view)
  }

  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <div className="dialog crop-dialog" role="dialog" aria-modal="true" aria-labelledby="crop-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="crop-title">{title}</h2>
        <div
          ref={stageRef}
          className="crop-stage"
          style={{ width: viewW, height: viewH }}
          tabIndex={0}
          aria-label="拖曳照片調整位置，方向鍵移動，加減鍵縮放"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
        >
          <img
            ref={imgRef}
            src={src}
            alt=""
            draggable={false}
            onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={nat ? {
              width: nat.w * cover * view.zoom,
              height: nat.h * cover * view.zoom,
              transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px)`,
            } : { opacity: 0 }}
          />
          <span className={'crop-ring' + (round ? '' : ' rect')} aria-hidden />
        </div>
        <label className="crop-zoom">
          <span aria-hidden>−</span>
          <input type="range" min={minZoom} max={MAX_ZOOM} step={0.01} value={view.zoom} onChange={(e) => zoomTo(Number(e.target.value))} aria-label="縮放"
            style={{ '--fill': `${((view.zoom - minZoom) / (MAX_ZOOM - minZoom)) * 100}%` } as CSSProperties} />
          <span aria-hidden>+</span>
        </label>
        <p className="crop-hint">拖曳照片調整位置，滾輪或雙指可縮放</p>
        <div className="btn-pair">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>取消</button>
          <button type="button" className="btn btn-primary" onClick={confirm} disabled={!nat}>確定</button>
        </div>
      </div>
    </div>
  )
}

/** Any pixel less than fully opaque? (sampled on a grid: a cut-out's background is large) */
function hasAlpha(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const data = ctx.getImageData(0, 0, w, h).data
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 40000)))
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) if (data[(y * w + x) * 4 + 3] < 250) return true
  }
  return false
}
