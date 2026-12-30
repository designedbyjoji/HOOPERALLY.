import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { GUIDES } from '../lib/guides'
import type { Guide as GuideItem } from '../lib/guides'
import { Empty } from '../components/ui'
import { IconBack } from '../components/Icons'

/**
 * 使用說明 (from 設定與動態, or the card on the first visit): a short video per feature. Swipe sideways to go
 * through them, or pick one by name above. Only the video in the middle plays, from its start.
 */
export function Guide() {
  const nav = useNavigate()
  const [active, setActive] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const names = useRef<HTMLDivElement>(null)

  // the slide nearest the middle is the one shown
  const onScroll = () => {
    const el = track.current
    if (!el) return
    const mid = el.scrollLeft + el.clientWidth / 2
    let best = 0
    let gap = Infinity
    ;[...el.children].forEach((c, i) => {
      const s = c as HTMLElement
      const d = Math.abs(s.offsetLeft + s.offsetWidth / 2 - mid)
      if (d < gap) [best, gap] = [i, d]
    })
    setActive(best)
  }

  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
  const go = (i: number) => {
    const el = track.current
    const s = el?.children[i] as HTMLElement | undefined
    if (!el || !s) return
    // far away: jump, rather than run past every video in between
    const near = Math.abs(i - active) <= 2 && !still()
    el.scrollTo({ left: s.offsetLeft + s.offsetWidth / 2 - el.clientWidth / 2, behavior: near ? 'smooth' : 'auto' })
  }

  // keep the active name in view (only that row scrolls, not the page)
  useEffect(() => {
    const row = names.current
    const chip = row?.children[active] as HTMLElement | undefined
    if (row && chip) row.scrollTo({ left: chip.offsetLeft + chip.offsetWidth / 2 - row.clientWidth / 2, behavior: still() ? 'auto' : 'smooth' })
  }, [active])

  return (
    <div className="set-page guide-page">
      <header className="gmap-head set-head">
        <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/me'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">HOW TO PLAY</span>
          <span className="gmap-sub">使用說明</span>
        </h1>
        <span className="gmap-back" aria-hidden />
      </header>

      {GUIDES.length === 0 ? (
        <Empty>使用說明準備中。</Empty>
      ) : (
        <>
          <div className="guide-names" ref={names} role="group" aria-label="選擇功能">
            {GUIDES.map((g, i) => (
              <button key={g.id} type="button" className={i === active ? 'on' : ''} aria-pressed={i === active} onClick={() => go(i)}>{g.title}</button>
            ))}
          </div>
          <div className="guide-track" ref={track} onScroll={onScroll} tabIndex={0} aria-label="教學影片，左右滑動切換">
            {GUIDES.map((g, i) => <Slide key={g.id} guide={g} on={i === active} near={Math.abs(i - active) <= 1} onSelect={() => go(i)} />)}
          </div>
          <footer className="guide-foot">
            <p aria-live="polite">{GUIDES[active].note}</p>
            <Link to={GUIDES[active].to} className="glass-chip">前往{GUIDES[active].title}</Link>
          </footer>
        </>
      )}
    </div>
  )
}

/** One video. `near`: next to the one shown, so its first seconds load ahead. Tap to pause and play. */
function Slide({ guide, on, near, onSelect }: { guide: GuideItem; on: boolean; near: boolean; onSelect: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  const bar = useRef<HTMLElement>(null)
  const [paused, setPaused] = useState(false)
  const [failed, setFailed] = useState(false)

  const play = () => void ref.current?.play().catch(() => setPaused(true))
  useEffect(() => {
    const v = ref.current
    if (!v) return
    if (on) {
      v.currentTime = 0
      setPaused(false)
      play()
    } else v.pause()
  }, [on])

  // back from another app: the phone had paused it
  useEffect(() => {
    if (!on || paused) return
    const back = () => document.visibilityState === 'visible' && play()
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [on, paused])

  const tap = () => {
    const v = ref.current
    if (!on || !v) return onSelect()
    if (failed) {
      setFailed(false)
      v.load()
      return play()
    }
    if (v.paused) {
      setPaused(false)
      play()
    } else {
      setPaused(true)
      v.pause()
    }
  }

  return (
    <button type="button" className={'guide-slide' + (on ? ' on' : '')} onClick={tap} tabIndex={on ? 0 : -1} aria-label={`${guide.title}教學影片${on ? (paused ? '，點一下播放' : '，點一下暫停') : ''}`}>
      <video
        ref={ref}
        src={near ? guide.video : undefined}
        poster={guide.poster}
        muted
        loop
        playsInline
        preload={near ? 'auto' : 'none'}
        onError={() => near && setFailed(true)}
        onTimeUpdate={(e) => {
          const v = e.currentTarget
          if (bar.current && v.duration) bar.current.style.transform = `scaleX(${v.currentTime / v.duration})`
        }}
      />
      {on && (paused || failed) && (
        <span className="guide-pause" aria-hidden>
          {failed ? '影片載入失敗，點一下重試' : <svg width="30" height="30" viewBox="0 0 14 14"><path d="M3 1.2v11.6L12.4 7z" fill="currentColor" /></svg>}
        </span>
      )}
      <span className="guide-bar" aria-hidden><i ref={bar} /></span>
    </button>
  )
}
