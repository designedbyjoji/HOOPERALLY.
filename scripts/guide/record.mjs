/**
 * Records a 使用說明 video: the real app in an iPhone-sized Chromium, driven by a script, with a touch dot
 * and captions. Every /api call is answered here with made-up data and only Google Maps is
 * reached outside localhost, so nothing is saved, no player is notified and no personal data shows.
 * GUIDE_ME=<json file> gives the signed-in player a name and photo: { displayName, avatarUrl }.
 * The dev server must be on 5173: the Maps key only accepts that port.
 * What happens in each video is in guides.mjs.
 * Run (with a dev server up): PLAYWRIGHT=<path to playwright/index.mjs> node scripts/guide/record.mjs <name> <out folder> [http://localhost:5173]
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { COURTS, GUIDES, PLAYERS, SHIFT, now, setPage } from './guides.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright')
const [name, out, base = 'http://localhost:5173'] = process.argv.slice(2)
const HERE = dirname(fileURLToPath(import.meta.url))

const me = {
  id: 'demo-me', handle: 'hooper', displayName: '示範球友', provider: 'line', providerId: 'demo', profileComplete: true,
  gender: 'other', height: 180, weight: 75, positions: ['G'], intensity: 'mid', showBasicInfo: false, avatarHue: 20,
  createdAt: now() - 9e9, stats: { friends: 12, games: 18, wins: 10, losses: 7 },
  ...(process.env.GUIDE_ME ? JSON.parse(readFileSync(process.env.GUIDE_ME, 'utf8')) : {}),
}
const guide = GUIDES[name]
if (!guide || !out) throw new Error(`usage: record.mjs <${Object.keys(GUIDES).join('|')}> <out folder>`)
mkdirSync(out, { recursive: true })

const db = {
  users: [me, ...PLAYERS], courts: COURTS, games: [], friendships: [], messages: [], results: [], playlists: [], favoriteCourts: [],
  shoes: [], shoeModels: [], cards: [], events: [], myEvents: [], blocked: [], threadSettings: [], ratedGames: [], appReviewDue: false, gameNotices: [],
  ...guide.db?.(me),
}
/** What the server would do with each action the guides use, on `db` alone. */
const pairKey = (id) => [me.id, id].sort().join('|')
let made = 0
const ACTIONS = {
  createGame: (g) => { db.games.push({ ...g, id: 'demo-game', hostId: me.id, playerIds: [me.id], joinedAt: [now()], createdAt: now() }); return 'demo-game' },
  joinGame: ({ id }) => { db.games.find((g) => g.id === id).playerIds.push(me.id) },
  setResult: ({ gameId, result }) => {
    db.results = db.results.filter((r) => r.gameId !== gameId)
    if (result) db.results.push({ userId: me.id, gameId, result })
    me.stats = { ...me.stats, wins: 10 + db.results.filter((r) => r.result === 'win').length }
  },
  acceptFriend: ({ fromId }) => { Object.assign(db.friendships.find((f) => f.key === pairKey(fromId)), { status: 'accepted', acceptedAt: now() }) },
  sendFriendRequest: ({ toId }) => { db.friendships.push({ key: pairKey(toId), from: me.id, to: toId, status: 'pending', at: now() }) },
  sendMessage: ({ toId, replyToId, ...m }) => {
    const q = db.messages.find((x) => x.id === replyToId)
    db.messages.push({ ...m, id: 'sent' + ++made, threadKey: pairKey(toId), fromId: me.id, at: now(), ...(q ? { replyTo: { id: q.id, fromId: q.fromId, kind: q.kind, text: q.text } } : {}) })
  },
  addFavoriteCourt: ({ courtId }) => { db.favoriteCourts.push({ courtId, isDefault: false, createdAt: now() }) },
  setDefaultFavoriteCourt: ({ courtId }) => { db.favoriteCourts = db.favoriteCourts.map((f) => ({ ...f, isDefault: f.courtId === courtId })) },
  submitEvent: (e) => { db.myEvents.push({ ...e, id: 'demo-event', status: 'pending', adminNote: '', createdAt: now(), reviewedAt: null, startsOn: e.startsOn || null, endsOn: e.endsOn || null }); return 'demo-event' },
}

// the scale is set on the browser itself: the screencast then comes at 2x, not at CSS size
const browser = await chromium.launch({
  args: ['--force-device-scale-factor=2', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', ...(name === 'clipboard' || guide.camera ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] : []),
    ...(guide.camera ? [`--use-file-for-fake-video-capture=${await fakeCamera()}`] : [])],
})
const ctx = await browser.newContext({
  viewport: { width: 402, height: 874 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-TW', timezoneId: 'Asia/Taipei',
  serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write', ...(name === 'clipboard' || guide.camera ? ['camera', 'microphone'] : [])],
})
await ctx.route('**/*', (r) => {
  const u = new URL(r.request().url())
  if (/\.(googleapis|gstatic)\.com$/.test(u.hostname)) return r.continue()
  if (u.origin !== base) return ['data:', 'blob:'].includes(u.protocol) ? r.continue() : r.abort()
  if (!u.pathname.startsWith('/api/')) return r.continue()
  if (u.pathname === '/api/action') {
    const { type, ...input } = r.request().postDataJSON()
    const value = ACTIONS[type]?.(input)
    return r.fulfill({ json: { ok: true, value, state: { me: me.id, ...db } } })
  }
  if (u.pathname === '/api/users') {
    const q = u.searchParams.get('q')
    return r.fulfill({ json: { users: PLAYERS.filter((p) => (q ? p.displayName.includes(q) || p.handle.includes(q) : p.id === u.searchParams.get('id'))) } })
  }
  if (u.pathname === '/api/profile') return r.fulfill({ json: { cards: [], shoes: [], playlists: [] } })
  return r.fulfill({ json: u.pathname === '/api/auth/accounts' ? { accounts: [] } : { ok: true, me: me.id, ...db } })
})
await ctx.addInitScript(([storage, shift]) => {
  const Real = Date
  globalThis.Date = class extends Real {
    constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift) }
    static now() { return Real.now() + shift }
  }
  if (sessionStorage.getItem('hooperally.splashed')) return
  sessionStorage.setItem('hooperally.splashed', '1')
  for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, JSON.stringify(v))
}, [{ 'hooperally.guide-hint': 1, ...guide.storage?.() }, SHIFT])
const page = await ctx.newPage()
setPage(page)
page.on('pageerror', (e) => console.error('page error:', e.message))
const cdp = await ctx.newCDPSession(page)
// the notch and home indicator of the frame drawn around the screen
await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 62, topMax: 62, bottom: 34, bottomMax: 34 } })
await page.goto(`${base}/#${guide.route}`)
await page.waitForTimeout(3500)
if (guide.ready) await page.locator(guide.ready).first().waitFor({ timeout: 15000 })

await page.evaluate(() => {
  const s = document.createElement('style')
  s.textContent = `
    #g-dot{position:fixed;left:0;top:0;z-index:99998;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;pointer-events:none;
      background:rgb(255 255 255/.45);border:2px solid #fff;box-shadow:0 0 0 1px rgb(0 0 0/.35),0 3px 12px rgb(0 0 0/.4);opacity:0;
      transition:translate .4s cubic-bezier(.3,.7,.3,1),scale .13s,opacity .2s}
    #g-dot.drag{transition:scale .13s}#g-dot.on{opacity:1}#g-dot.press{scale:.72;background:rgb(255 255 255/.8)}`
  document.head.append(s)
  document.body.append(Object.assign(document.createElement('div'), { id: 'g-dot' }))
})

const wait = (ms) => page.waitForTimeout(ms)
/** the captions sit above the phone, added when the video is put together */
const captions = []
const say = async (text) => {
  await page.evaluate(() => document.getElementById('g-dot').classList.remove('on'))
  captions.push({ text, at: Date.now() / 1000 })
  await wait(1200)
}
const locate = (t) => (typeof t === 'string' ? page.locator(t).first() : t)
/** the middle of an element, scrolled into view first; a plain { x, y } is used as it is */
const middle = async (target) => {
  if (typeof target === 'function') target = await target()
  if (typeof target.x === 'number') return target
  const el = locate(target)
  let box = await el.boundingBox({ timeout: 5000 })
  // under something else (a header, the tab bar) or off the screen: bring it to the middle
  const covered = box && await el.evaluate((n) => {
    const r = n.getBoundingClientRect()
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return !top || !(n.contains(top) || top.contains(n))
  })
  if (covered) {
    await el.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'smooth' }))
  }
  // still sliding in, or the page still scrolling: wait until it stays put
  for (let i = 0; i < 25; i++) {
    const was = box
    await wait(70)
    box = await el.boundingBox()
    if (was && box && Math.abs(was.x - box.x) + Math.abs(was.y - box.y) < 0.5 && (!covered || i > 4)) break
  }
  if (!box) throw new Error('not on screen: ' + target)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
const dot = (p, cls = {}) => page.evaluate(([p, cls]) => {
  const d = document.getElementById('g-dot')
  if (p) d.style.translate = `${p.x}px ${p.y}px`
  for (const [k, v] of Object.entries({ on: true, ...cls })) d.classList.toggle(k, v)
}, [p, cls])
const point = async (target) => {
  const p = await middle(target)
  await dot(p)
  await wait(460)
  return p
}
const press = async (target, ms) => {
  const p = await point(target)
  await dot(null, { press: true })
  await page.mouse.move(p.x, p.y)
  await page.mouse.down(); await wait(ms); await page.mouse.up()
  await dot(null, { press: false })
}
const tap = (t) => press(t, 110)
const hold = (t) => press(t, 850)
const drag = async (from, to) => {
  const a = await point(from)
  const b = await middle(to)
  await page.mouse.move(a.x, a.y)
  await dot(null, { press: true, drag: true })
  await page.mouse.down()
  for (let i = 1; i <= 30; i++) {
    const k = i / 30, e = k * k * (3 - 2 * k)
    const p = { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e }
    await page.mouse.move(p.x, p.y)
    await dot(p)
    await wait(12)
  }
  await page.mouse.up()
  await dot(null, { press: false, drag: false })
}
const type = (text, delay) => page.keyboard.type(text, { delay })
const tools = {
  say, wait, tap, hold, point, drag, type,
  key: (k) => page.keyboard.press(k),
  /** a button (or tab, …) by its words */
  btn: (text, role = 'button') => page.getByRole(role, { name: text, exact: true }).last(),
  /** the same, in the sheet or dialog on top */
  sheetBtn: (text) => page.locator('.sheet-backdrop').last().getByRole('button', { name: text, exact: true }).last(),
  item: (text) => page.getByRole('menuitem', { name: text }).last(),
  go: (path) => page.evaluate((p) => { location.hash = '#' + p }, path),
  fill: async (target, text) => { await tap(target); await page.keyboard.press('ControlOrMeta+A'); await type(text, 75); await tools.blur() },
  /** done typing: what the keyboard moved goes back before the next tap */
  blur: async () => { await page.evaluate(() => document.activeElement?.blur()); await wait(400) },
  /** a spot in an element, by fractions of its size */
  spot: (sel, fx, fy) => async () => { const b = await page.locator(sel).first().boundingBox(); return { x: b.x + b.width * fx, y: b.y + b.height * fy } },
  /** 上傳: the picker can't be shown, so the dot taps the button and the picture is there */
  poster: async (input, button) => { await point(button); await page.locator(input).first().setInputFiles({ name: 'poster.png', mimeType: 'image/png', buffer: await posterPicture() }) },
}

const dir = join(out, name + '-frames')
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
const frames = []
let start = 0
cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  start ||= metadata.timestamp
  // the page draws up to 60 a second, the video keeps 30
  if (frames.length && metadata.timestamp - start - frames.at(-1).t < 1 / 45) return
  const file = String(frames.length).padStart(5, '0') + '.jpg'
  writeFileSync(join(dir, file), Buffer.from(data, 'base64'))
  frames.push({ file, t: metadata.timestamp - start })
})
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 804, maxHeight: 1748 })
try {
  await guide.run(tools)
} catch (e) {
  await page.screenshot({ path: join(out, name + '-error.png') })
  throw e
} finally {
  await cdp.send('Page.stopScreencast').catch(() => {})
}
await drawParts()
await browser.close()
const encoder = join(out, '.encode')
if (!existsSync(encoder)) execFileSync('swiftc', ['-O', '-suppress-warnings', join(HERE, 'encode.swift'), '-o', encoder])
console.log(name, execFileSync(encoder, [dir, join(out, name + '.mp4')]).toString().trim())
rmSync(dir, { recursive: true, force: true })

/** The still parts of the video, drawn by the browser in the app's own font: the phone and each caption. */
async function drawParts() {
  const W = 1080, H = 1920
  const SCREEN = { w: 722, h: 1570, x: 179, y: 290, r: 98 } // 402 × 874 at 1.796
  const p = await ctx.newPage()
  await p.setViewportSize({ width: W / 2, height: H / 2 })
  await p.goto(`${base}/fonts/fonts.css`)
  const k = SCREEN.w / 402 / 2 // css px on this page per app px
  const box = `left:${SCREEN.x / 2}px;top:${SCREEN.y / 2}px;width:${SCREEN.w / 2}px;height:${SCREEN.h / 2}px`
  const light = guide.lightPage ? '#111' : '#fff'
  const shot = async (body, file, clip, then) => {
    await p.setContent(`<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="${base}/fonts/fonts.css"><style>*{box-sizing:border-box}html,body{margin:0;background:transparent}
      .cap{position:absolute;inset:0 0 auto;height:138px;display:grid;place-items:center;white-space:nowrap;color:#161616;font:600 21px/1.4 'Chiron Hei HK';letter-spacing:.06em}
      .bar{position:absolute;color:${light};font:600 ${17 * k}px -apple-system,sans-serif}</style>${body}`)
    await p.evaluate(() => document.fonts.ready)
    await then?.()
    await p.waitForTimeout(150)
    await p.screenshot({ path: join(dir, file), omitBackground: true, clip })
  }
  // the app's white story backdrop (cardStory in src/lib/playerCard.ts): faint courts, none behind the caption
  const court = readFileSync(join(HERE, '../../src/assets/court-black.jpg')).toString('base64')
  await shot(`<canvas id="c" width="${W}" height="${H}" style="position:absolute;inset:0;width:${W / 2}px"></canvas>`, 'back.png', undefined, async () => {
    await p.evaluate(async ([src, W, H]) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const f = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
      const x = f.getContext('2d')
      x.drawImage(img, 0, 0)
      const d = x.getImageData(0, 0, f.width, f.height)
      for (let i = 0; i < d.data.length; i += 4) {
        d.data[i + 3] = (255 - (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3) * 0.11
        d.data[i] = d.data[i + 1] = d.data[i + 2] = 0
      }
      x.putImageData(d, 0, 0)
      const ctx = document.getElementById('c').getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, W, H)
      const h = 196 * (img.height / img.width)
      for (let row = 0, y = -40; y < H; row++, y += 96)
        for (let cx = (row % 2 ? 30 : 290) - 520; cx < W; cx += 520)
          if (y + h < 84 || y > 192 || cx + 196 < 120 || cx > W - 120) ctx.drawImage(f, cx, y, 196, h)
    }, ['data:image/jpeg;base64,' + court, W, H])
  })
  const at = (l, t, w, h) => `position:absolute;left:${l * k}px;top:${t * k}px;width:${w * k}px;height:${h * k}px`
  await shot(`
    <div style="position:absolute;${box};border-radius:${SCREEN.r / 2}px;box-shadow:0 0 0 7px #050505,0 0 0 9.5px #8d8d92,0 0 0 10.5px #3a3a3d,0 14px 34px 8px rgb(0 0 0/.22);background:#050505"></div>`, 'phone.png')
  await shot(`
    <div style="position:absolute;${box}">
      <i style="${at(138, 14, 126, 37)};border-radius:99px;background:#000"></i>
      <span class="bar" style="${at(30, 22, 80, 22)};text-align:center">9:41</span>
      <svg style="${at(300, 26, 76, 14)};color:${light}" viewBox="0 0 76 14" fill="currentColor">
        <rect x="0" y="8.5" width="3.2" height="4.5" rx="1"/><rect x="5" y="6" width="3.2" height="7" rx="1"/><rect x="10" y="3.3" width="3.2" height="9.7" rx="1"/><rect x="15" y=".6" width="3.2" height="12.4" rx="1"/>
        <path d="M32.500 2.700c2.400 0 4.600.9 6.300 2.500l1.200-1.300A10.900 10.900 0 0 0 32.500.900c-2.900 0-5.500 1.100-7.500 3l1.200 1.300a9 9 0 0 1 6.300-2.500zm0 4.100c1.300 0 2.500.5 3.400 1.300l1.300-1.300a6.900 6.900 0 0 0-9.400 0l1.300 1.300c.9-.8 2.100-1.300 3.400-1.300zm2 2.800a3 3 0 0 0-4 0l2 2.100z"/>
        <rect x="47.500" y=".9" width="24" height="12" rx="3.600" fill="none" stroke="currentColor" opacity=".45"/><rect x="49.300" y="2.700" width="20.400" height="8.400" rx="2.100"/><path d="M73 5v4c.8-.3 1.400-1.100 1.400-2S73.800 5.300 73 5z" opacity=".5"/>
      </svg>
      <i style="${at(131, 861, 140, 5)};border-radius:99px;background:${light}"></i>
    </div>`, 'bar.png')
  for (const [i, c] of captions.entries()) await shot(`<div class="cap">${c.text}</div>`, `cap${i}.png`)
  writeFileSync(join(dir, 'video.json'), JSON.stringify({
    width: W, height: H, screen: SCREEN, frames,
    captions: captions.map((c, i) => ({ file: `cap${i}.png`, t: Math.max(0, c.at - start) })),
  }))
}

/** A made-up tournament picture for 刊登賽事. */
async function posterPicture() {
  const p = await ctx.newPage()
  await p.setViewportSize({ width: 480, height: 420 })
  await p.setContent(`<meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;height:420px;background:radial-gradient(circle at 70% 45%,#ffb25b,#d4501e 45%,#5c1417)">
    <svg viewBox="0 0 480 420" width="480" height="420"><g fill="none" stroke="#2a1608" stroke-width="7"><circle cx="300" cy="200" r="140" fill="#ef7d22"/><path d="M160 200h280M300 60v280M205 98c60 54 60 150 0 204M395 98c-60 54-60 150 0 204"/></g></svg>`)
  const png = await p.screenshot()
  await p.close()
  return png
}

/** What the phone's camera "sees" in 賽事錄影: a drawn court with a ball going in, as a looping MJPEG. */
async function fakeCamera() {
  const file = join(out, '.camera.mjpeg')
  if (existsSync(file)) return file
  const b = await chromium.launch()
  const p = await b.newPage()
  const shots = await p.evaluate(() => {
    const W = 1280, H = 720, N = 60
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H })
    const x = c.getContext('2d')
    const quad = (pts, fill) => { x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); if (fill) { x.fillStyle = fill; x.fill() } else x.stroke() }
    const person = (px, py, s, color, sway) => {
      x.save(); x.translate(px + sway, py); x.scale(s, s)
      x.fillStyle = 'rgba(0,0,0,.25)'; x.beginPath(); x.ellipse(0, 4, 34, 9, 0, 0, 7); x.fill()
      x.lineCap = 'round'; x.strokeStyle = '#7a4a2e'; x.lineWidth = 13
      x.beginPath(); x.moveTo(-10, -70); x.lineTo(-15, 0); x.moveTo(10, -70); x.lineTo(16, 0); x.moveTo(-20, -135); x.lineTo(-38, -95); x.moveTo(20, -135); x.lineTo(36, -170); x.stroke()
      x.fillStyle = color; x.beginPath(); x.roundRect(-23, -148, 46, 66, 12); x.fill(); x.fillRect(-21, -90, 42, 34)
      x.fillStyle = '#7a4a2e'; x.beginPath(); x.arc(0, -168, 16, 0, 7); x.fill()
      x.restore()
    }
    const out = []
    for (let n = 0; n < N; n++) {
      const t = n / N, s = Math.sin(t * Math.PI * 2)
      let g = x.createLinearGradient(0, 0, 0, 330); g.addColorStop(0, '#39414d'); g.addColorStop(1, '#6c7683')
      x.fillStyle = g; x.fillRect(0, 0, W, 330)
      x.fillStyle = 'rgba(255,255,255,.07)'; for (let i = 0; i < 9; i++) x.fillRect(i * 150 + 20, 40, 100, 150)
      g = x.createLinearGradient(0, 330, 0, H); g.addColorStop(0, '#b67a42'); g.addColorStop(1, '#dca05f')
      x.fillStyle = g; x.fillRect(0, 330, W, H)
      x.strokeStyle = 'rgba(90,50,20,.18)'; x.lineWidth = 2; for (let i = -12; i < 24; i++) { x.beginPath(); x.moveTo(640 + (i - 6) * 70, 330); x.lineTo(640 + (i - 6) * 190, H); x.stroke() }
      quad([[500, 345], [780, 345], [890, 560], [390, 560]], '#8d2a24')
      x.strokeStyle = '#fff'; x.lineWidth = 6; quad([[500, 345], [780, 345], [890, 560], [390, 560]])
      x.beginPath(); x.ellipse(640, 560, 250, 62, 0, 0, Math.PI); x.stroke()
      x.beginPath(); x.moveTo(170, 345); x.bezierCurveTo(60, 760, 1220, 760, 1110, 345); x.stroke()
      x.fillStyle = '#2b2f36'; x.fillRect(630, 120, 20, 225)
      x.fillStyle = 'rgba(255,255,255,.93)'; x.fillRect(545, 70, 190, 120); x.strokeStyle = '#c8402f'; x.lineWidth = 5; x.strokeRect(605, 115, 70, 55)
      person(330, 520, 1, '#3d82dc', s * 14); person(900, 500, 0.95, '#b83c3a', -s * 16); person(520, 450, 0.8, '#b83c3a', s * 10); person(770, 640, 1.2, '#3d82dc', -s * 8)
      const k = Math.min(1, t / 0.62)
      const bx = 830 + (640 - 830) * k, by = t < 0.62 ? 440 + (195 - 440) * k - Math.sin(k * Math.PI) * 260 : 195 + ((t - 0.62) / 0.38) ** 2 * 230
      x.fillStyle = '#ef7d22'; x.beginPath(); x.arc(bx, by, 19, 0, 7); x.fill(); x.strokeStyle = '#2a1608'; x.lineWidth = 2.5; x.stroke(); x.beginPath(); x.moveTo(bx - 19, by); x.lineTo(bx + 19, by); x.moveTo(bx, by - 19); x.lineTo(bx, by + 19); x.stroke()
      x.strokeStyle = 'rgba(255,255,255,.85)'; x.lineWidth = 2.5; for (let i = 0; i < 6; i++) { x.beginPath(); x.moveTo(608 + i * 13, 196); x.lineTo(618 + i * 9, 246); x.stroke() }
      x.strokeStyle = '#e2502d'; x.lineWidth = 7; x.beginPath(); x.ellipse(640, 195, 36, 10, 0, 0, 7); x.stroke()
      out.push(c.toDataURL('image/jpeg', 0.9).split(',')[1])
    }
    return out
  })
  await b.close()
  writeFileSync(file, Buffer.concat(shots.map((d) => Buffer.from(d, 'base64'))))
  return file
}
