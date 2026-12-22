/**
 * The brand fonts, loaded up front. fonts.css uses font-display: swap, and a face is only fetched
 * and decoded once some text uses it, so the first page after the cover (which is all pictures)
 * used to draw in the fallback font and then jump to Dela Gothic / Chiron a moment later.
 * Asking for them here, while the cover is up, means the app's first frame already has them.
 * Root waits for this; it gives up after 2.5 seconds so a slow connection never holds the app.
 */
const FACES = [
  "400 16px 'Dela Gothic One'", // HOOPER. RALLY., page titles, scoreboards
  "400 16px 'Chiron Hei HK'",
  "700 16px 'Chiron Hei HK'",
]

export const fontsReady: Promise<void> =
  typeof document !== 'undefined' && document.fonts
    ? Promise.race([
        Promise.all(FACES.map((f) => document.fonts.load(f, 'HOOPERALLY. 球聚'))).then(() => undefined),
        new Promise<void>((r) => setTimeout(r, 2500)),
      ]).catch(() => undefined)
    : Promise.resolve()
