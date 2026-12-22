import { IconPinSolid } from './Icons'

/**
 * 建立球局 → 出票: once 建立球局 is pressed, the 確認資料 card gives way to a ticket printing out of a
 * slot. It feeds out most of the way while the game is saved (and waits there if the server is slow),
 * feeds out the rest, gets a GAME ON stamp, and flies up as the game's page comes in.
 * Editing a game (quick) skips the printing: the whole ticket shows at once and gets an 已更新 stamp.
 * A failed save drops the ticket and the card comes back with the error.
 *
 * GameForm runs the phases (and their timing); this only draws them. CSS: index.css, "出票".
 */
export type PrintPhase = 'printing' | 'stamped' | 'leaving' | 'failed'

/** How long each phase plays, in ms (GameForm waits these out; the CSS uses the same numbers). */
export const PRINT_MS = { feed: 1100, quick: 350, stamp: 950, leave: 380, fail: 520 }

export function TicketPrint({
  phase,
  quick,
  title,
  when,
  place,
}: {
  phase: PrintPhase
  quick: boolean
  title: string
  when: string
  place: string
}) {
  const stamp = quick ? '已更新' : 'GAME ON'
  const status = phase === 'failed' ? '' : phase === 'printing' ? (quick ? '儲存中…' : '出票中…') : quick ? '球局已更新' : '球局已建立！'
  return (
    <div className={`tp tp-${phase}` + (quick ? ' tp-quick' : '')} role="status" aria-live="polite">
      <div className="tp-machine">
        <div className="tp-slot" aria-hidden />
        <div className="tp-paper">
          <article className="tp-ticket" aria-hidden>
            <div className="tp-top">
              <span className="tp-brand">HOOPERALLY.</span>
              <span className="tp-kind">GAME TICKET</span>
            </div>
            <h2 className="tp-title">{title}</h2>
            <div className="tp-perf" />
            <div className="tp-foot">
              <span>{when}</span>
              <span className="tp-place"><IconPinSolid width={11} height={15} /> {place}</span>
            </div>
            <span className="tp-stamp">{stamp}</span>
          </article>
        </div>
      </div>
      <p className="tp-status">{status}</p>
    </div>
  )
}
