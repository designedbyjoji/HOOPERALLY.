import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { lineLength, strokePaths, TOOLS } from '../lib/tactics'
import type { TacticLine, Tool } from '../lib/tactics'

type P = { x: number; y: number }
/** upright-court fraction ↔ screen fraction, as on the clipboard page */
const toScreen = (x: number, y: number, wide: boolean): P => (wide ? { x: y, y: 1 - x } : { x, y })
const fromScreen = (x: number, y: number, wide: boolean): [number, number] => (wide ? [1 - y, x] : [x, y])
const r4 = (n: number) => Math.round(n * 10000) / 10000

/** The drawn lines (and the one being drawn), under the pieces. */
export function LinesLayer({ lines, draft, size, wide }: { lines: TacticLine[]; draft: TacticLine | null; size: { w: number; h: number }; wide: boolean }) {
  if (!size.w) return null
  const all = draft ? [...lines, draft] : lines
  return (
    <svg className="cb-lines" viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden>
      {all.map((l, i) => {
        if (l.pts.length < 2) return null
        const px = l.pts.map(([x, y]) => {
          const s = toScreen(x, y, wide)
          return { x: s.x * size.w, y: s.y * size.h }
        })
        const { body, cap, dashed } = strokePaths(l.tool, px)
        return (
          <g key={i}>
            {/* white casing underneath, so a line stays readable where it crosses the logo or a key */}
            <path d={`${body} ${cap}`} className="cb-stroke-halo" />
            <path d={body} className={'cb-stroke' + (dashed ? ' dashed' : '')} />
            <path d={cap} className="cb-stroke" />
          </g>
        )
      })}
    </svg>
  )
}

/** Catches strokes over the whole court while a pen is picked (pieces can't be dragged meanwhile). */
export function DrawPad({ tool, wide, onDraft, onCommit }: { tool: Tool; wide: boolean; onDraft: (l: TacticLine | null) => void; onCommit: (l: TacticLine) => void }) {
  const pts = useRef<P[] | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  const local = (e: ReactPointerEvent): P => {
    const r = ref.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const asLine = (list: P[]): TacticLine => {
    const r = ref.current!.getBoundingClientRect()
    return { tool, pts: list.map((p) => fromScreen(r4(p.x / r.width), r4(p.y / r.height), wide)) }
  }

  return (
    <div
      ref={ref}
      className="cb-drawpad"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        pts.current = [local(e)]
      }}
      onPointerMove={(e) => {
        const list = pts.current
        if (!list) return
        const p = local(e)
        const last = list[list.length - 1]
        if (Math.hypot(p.x - last.x, p.y - last.y) < 4) return
        list.push(p)
        onDraft(asLine(list))
      }}
      onPointerUp={() => {
        const list = pts.current
        pts.current = null
        onDraft(null)
        // a tap or a tiny scribble isn't a line
        if (list && list.length > 1 && lineLength(list) > 16) onCommit(asLine(list))
      }}
      onPointerCancel={() => {
        pts.current = null
        onDraft(null)
      }}
    />
  )
}

/** Little sample of each stroke, like a play-diagram legend. */
export function ToolIcon({ tool }: { tool: Tool }) {
  const line = 'M3 9 H33'
  return (
    <svg width="40" height="18" viewBox="0 0 40 18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {tool === 'cut' && <path d={`${line} M28 4 L35 9 L28 14`} />}
      {tool === 'pass' && <><path d={line} strokeDasharray="3.5 3.5" /><path d="M28 4 L35 9 L28 14" /></>}
      {tool === 'dribble' && <path d="M3 9 q3 -6 6 0 t6 0 t6 0 t6 0 L33 9 M28 4 L35 9 L28 14" />}
      {tool === 'screen' && <path d="M3 9 H34 M34 2 V16" strokeWidth="2.6" />}
      {tool === 'dho' && <path d="M5 9 H35 M16 2 V16 M24 2 V16" />}
    </svg>
  )
}

/**
 * 畫筆: sits between the two team pills. The main button shows the pen in use and opens the list of
 * strokes; undo removes the last line, the bin clears them all.
 */
export function PenPill({
  tool,
  setTool,
  canUndo,
  onUndo,
  onClear,
  children,
}: {
  tool: Tool | null
  setTool: (t: Tool | null) => void
  canUndo: boolean
  onUndo: () => void
  onClear: () => void
  /** more buttons at the end of the pill (錄影) */
  children?: ReactNode
}) {
  const [menu, setMenu] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  // close the list on a tap anywhere else
  useEffect(() => {
    if (!menu) return
    const off = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setMenu(false)
    }
    window.addEventListener('pointerdown', off)
    return () => window.removeEventListener('pointerdown', off)
  }, [menu])

  const current = TOOLS.find((t) => t.id === tool)
  return (
    <div className="cb-pen" ref={box}>
      {menu && (
        <div className="cb-pen-menu" role="menu" aria-label="畫筆">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              role="menuitemradio"
              aria-checked={tool === t.id}
              className={tool === t.id ? 'on' : ''}
              onClick={() => { setTool(tool === t.id ? null : t.id); setMenu(false) }}
            >
              <ToolIcon tool={t.id} />
              <span>{t.zh} <em>{t.en}</em></span>
            </button>
          ))}
          <button role="menuitemradio" aria-checked={tool === null} className={'cb-pen-move' + (tool === null ? ' on' : '')} onClick={() => { setTool(null); setMenu(false) }}>
            <MoveIcon />
            <span>移動棋子</span>
          </button>
        </div>
      )}
      <button
        className={'cb-pen-main' + (tool ? ' on' : '')}
        onClick={() => setMenu((v) => !v)}
        aria-expanded={menu}
        aria-label={current ? `畫筆：${current.zh}` : '畫筆'}
        title={current ? `${current.zh} ${current.en}` : '畫筆'}
      >
        {tool ? <ToolIcon tool={tool} /> : <PenIcon />}
      </button>
      <button className="cb-pen-btn" onClick={onUndo} disabled={!canUndo} aria-label="復原上一條線" title="復原">
        <UndoIcon />
      </button>
      <button className="cb-pen-btn" onClick={onClear} disabled={!canUndo} aria-label="清除所有線條" title="清除">
        <TrashIcon />
      </button>
      {children}
    </div>
  )
}

const ic = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
const PenIcon = () => (
  <svg {...ic}><path d="M4 20l1.2-4.6L16.5 4.1a2 2 0 0 1 2.9 0l.5.5a2 2 0 0 1 0 2.9L8.6 18.8z" /><path d="M14.5 6l3.5 3.5" /></svg>
)
const UndoIcon = () => (
  <svg {...ic}><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>
)
const TrashIcon = () => (
  <svg {...ic}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
)
const MoveIcon = () => (
  <svg width="40" height="18" viewBox="0 0 40 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M20 2v14M13 9h14M17 5l3-3 3 3M17 13l3 3 3-3M16 6l-3 3 3 3M24 6l3 3-3 3" />
  </svg>
)
