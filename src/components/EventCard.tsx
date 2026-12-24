import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { EventCardData } from '../types'

/**
 * A tournament's card on Home's「打個比賽？」: 主標題 and 附標題 on top, the two-line Slogan and
 * 了解更多 at the bottom, over the 主視覺. Links out to the tournament's own site;
 * with `preview` (the 賽事刊登 form, 管理後台) it is a plain box instead.
 */
export function EventCard({ event, preview, className = '' }: { event: EventCardData; preview?: boolean; className?: string }) {
  const style = event.image ? { backgroundImage: `url("${event.image}")` } : undefined
  const inner = (
    <>
      <div className="ev-top">
        <h3 className="ev-title">{event.title}</h3>
        {event.subtitle && <span className="ev-name">{event.subtitle}</span>}
      </div>
      <div className="mc-foot">
        <p className="mc-tagline">{event.tagline1}{event.tagline1 && event.tagline2 && <br />}{event.tagline2}</p>
        <span className="more-btn">了解更多</span>
      </div>
    </>
  )
  if (preview) return <div className={'event-card ' + className} style={style}>{inner}</div>
  return (
    <a className={'event-card ' + className} href={event.url} target="_blank" rel="noopener noreferrer" style={style}>
      {inner}
    </a>
  )
}

/** The carousel's last page: invites organizers to 刊登賽事 (/events/new). */
export function EventInviteCard() {
  return (
    <Link to="/events/new" className="event-card ev-invite">
      <div className="ev-top">
        <h3 className="ev-title">你有好的比賽？</h3>
        <span className="ev-name">場地準備好，對手交給我們。</span>
      </div>
      <div className="mc-foot">
        <p className="mc-tagline" aria-label="Show the court, fill the bracket.">SHOW THE COURT,<br />FILL THE BRACKET.</p>
        <span className="more-btn">刊登賽事</span>
      </div>
    </Link>
  )
}

/**
 * Cards side by side, one per page: swipe (or scroll) between them, with a page control under them.
 * Each child is one page.
 */
export function EventCarousel({ pages, label }: { pages: ReactNode[]; label: string }) {
  const track = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(0)

  /** How far the track scrolls from one page to the next: a page's width plus the gap. */
  const stepOf = (el: HTMLElement) => {
    const page = el.firstElementChild as HTMLElement | null
    return page ? page.offsetWidth + (parseFloat(getComputedStyle(el).columnGap) || 0) : 0
  }

  useEffect(() => {
    const el = track.current
    if (!el) return
    const onScroll = () => {
      const step = stepOf(el)
      if (step) setIndex(Math.max(0, Math.min(pages.length - 1, Math.round(el.scrollLeft / step))))
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [pages.length])

  const go = (i: number) => {
    const el = track.current
    if (el) el.scrollTo({ left: i * stepOf(el), behavior: 'smooth' })
  }

  return (
    <div className="ev-carousel">
      <div className="ev-track" ref={track} role="region" aria-roledescription="carousel" aria-label={label}>
        {pages.map((p, i) => (
          <div key={i} className="ev-page" role="group" aria-roledescription="slide" aria-label={`第 ${i + 1} 頁，共 ${pages.length} 頁`}>
            {p}
          </div>
        ))}
      </div>
      {pages.length > 1 && (
        <div className="ev-dots" role="tablist" aria-label="切換賽事">
          {pages.map((_, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              className={'ev-dot' + (i === index ? ' on' : '')}
              aria-selected={i === index}
              aria-label={`第 ${i + 1} 頁`}
              onClick={() => go(i)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
