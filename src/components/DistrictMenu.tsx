import { useState } from 'react'
import { CITIES } from '../lib/districts'
import type { UserLocation } from '../lib/store'
import { IconLocate } from './Icons'

/**
 * Pick a home area: GPS, then one folding section per city with its districts. The city of the
 * current pick starts open; the others start folded.
 */
export function DistrictMenu({ current, onPick, onGPS, className = '' }: {
  current: string
  onPick: (l: UserLocation) => void
  onGPS: () => void
  className?: string
}) {
  const [open, setOpen] = useState<string[]>(() => {
    const c = CITIES.find((x) => current.endsWith(x.city))
    return c ? [c.city] : []
  })
  const toggle = (city: string) => setOpen((o) => (o.includes(city) ? o.filter((x) => x !== city) : [...o, city]))

  return (
    <div className={'dmenu ' + className}>
      <button type="button" className="dmenu-gps" onClick={onGPS}><IconLocate width={16} height={16} /> 使用目前位置</button>
      {CITIES.map(({ city, districts }) => {
        const isOpen = open.includes(city)
        const picked = districts.find((l) => l.label === current)
        return (
          <section key={city} className={'dmenu-city' + (isOpen ? ' open' : '')}>
            <button type="button" className="dmenu-head" aria-expanded={isOpen} onClick={() => toggle(city)}>
              <b>{city}</b>
              <span className="dmenu-meta">{picked ? picked.label.split(',')[0] : `${districts.length} 區`}</span>
              <span className="dmenu-chev" aria-hidden>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7" /></svg>
              </span>
            </button>
            <div className="dmenu-fold">
              <div className="dmenu-clip" inert={!isOpen}>
              <div className="dmenu-grid">
                {districts.map((l) => (
                  <button type="button" key={l.label} className={l.label === current ? 'on' : ''} aria-pressed={l.label === current} onClick={() => onPick(l)}>
                    {l.label.split(',')[0]}
                  </button>
                ))}
              </div>
              </div>
            </div>
          </section>
        )
      })}
    </div>
  )
}
