import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'

/** Size of the crop circle on screen, in CSS pixels. */
const VIEW = 260
const MAX_ZOOM = 4

/**
 * 調整大頭貼: drag the photo to place it in the circle, and zoom with the slider,
 * the mouse wheel or two fingers. Resolves to a size×size JPEG data URL of what the circle shows.
 */
export function AvatarCropper({ file, size = 320, onDone, onCancel }: {
  file: File
  size?: number
  onDone: (dataUrl: string) => void
  onCancel: () => void
}) {
  const [src] = useState(() => URL.createObjectURL(file))
  const imgRef = useRef<HTMLImageElement>(null)
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null)
  // zoom 1 = the photo just covers the circle; x, y = how far its centre is moved, in screen pixels
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ dist: number; zoom: number } | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)

  useEffect(() => () => URL.revokeObjectURL(src), [src])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const cover = nat ? VIEW / Math.min(nat.w, nat.h) : 1

  /** Keep the photo covering the whole circle. */
  const clamp = (v: { zoom: number; x: number; y: number }) => {
    if (!nat) return v
    const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom))
    const maxX = (nat.w * cover * zoom - VIEW) / 2
    const maxY = (nat.h * cover * zoom - VIEW) / 2
    return { zoom, x: Math.min(maxX, Math.max(-maxX, v.x)), y: Math.min(maxY, Math.max(-maxY, v.y)) }
  }
  /** Zoom about the circle's centre. */
  const zoomTo = (zoom: number) =>
    setView((v) => {
      const z = Math.min(MAX_ZOOM, Math.max(1, zoom))
      return clamp({ zoom: z, x: (v.x * z) / v.zoom, y: (v.y * z) / v.zoom })
    })

  // The wheel listener must not be passive, so the page doesn't scroll while zooming.
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      setView((v) => {
        const z = Math.min(MAX_ZOOM, Math.max(1, v.zoom * Math.exp(-e.deltaY / 400)))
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
    const scale = cover * view.zoom // screen pixels per photo pixel
    const side = VIEW / scale
    const sx = nat.w / 2 - view.x / scale - side / 2
    const sy = nat.h / 2 - view.y / scale - side / 2
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)
    onDone(canvas.toDataURL('image/jpeg', 0.82))
  }

  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <div className="dialog crop-dialog" role="dialog" aria-modal="true" aria-labelledby="crop-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="crop-title">調整大頭貼</h2>
        <div
          ref={stageRef}
          className="crop-stage"
          style={{ width: VIEW, height: VIEW }}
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
          <span className="crop-ring" aria-hidden />
        </div>
        <label className="crop-zoom">
          <span aria-hidden>−</span>
          <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={view.zoom} onChange={(e) => zoomTo(Number(e.target.value))} aria-label="縮放"
            style={{ '--fill': `${((view.zoom - 1) / (MAX_ZOOM - 1)) * 100}%` } as CSSProperties} />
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
