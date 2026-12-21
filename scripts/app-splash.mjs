/**
 * The app's launch screen, red with HOOPERALLY. like the app's own cover:
 *   android/app/src/main/res/drawable*\/splash.png   scripts/app-splash.html drawn at each screen size
 *                                                   (Android 12 and later show the app icon on red instead)
 *   ios/App/App/Assets.xcassets/Splash*.imageset     the wordmark, court and credit as pictures for
 *                                                   ios/App/App/Base.lproj/LaunchScreen.storyboard, which lays them out
 * Needs Google Chrome installed. Usage: node scripts/app-splash.mjs
 */
import { execFile } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const root = resolve(import.meta.dirname, '..')
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const res = join(root, 'android', 'app', 'src', 'main', 'res')
const assets = join(root, 'ios', 'App', 'App', 'Assets.xcassets')

// Android's launch pictures, in pixels, and the density they are for
const ANDROID = {
  drawable: [480, 320, 1],
  'drawable-port-mdpi': [320, 480, 1],
  'drawable-port-hdpi': [480, 800, 1.5],
  'drawable-port-xhdpi': [720, 1280, 2],
  'drawable-port-xxhdpi': [960, 1600, 3],
  'drawable-port-xxxhdpi': [1280, 1920, 4],
  'drawable-land-mdpi': [480, 320, 1],
  'drawable-land-hdpi': [800, 480, 1.5],
  'drawable-land-xhdpi': [1280, 720, 2],
  'drawable-land-xxhdpi': [1600, 960, 3],
  'drawable-land-xxxhdpi': [1920, 1280, 4],
}

// iOS pictures at 3x, sized for the largest they're shown (the cover caps them at 300 / 260 / 141pt)
const IOS = {
  SplashWordmark: ['HOOPERALLY..svg', 300, 25 / 332],
  SplashCourt: ['court.webp', 260, 447 / 840],
  SplashCredit: ['DBJ.svg', 141, 61 / 145],
}

const types = { '.html': 'text/html', '.svg': 'image/svg+xml', '.webp': 'image/webp' }
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  const path = decodeURIComponent(url.pathname)
  if (path === '/part.html') {
    // one picture filling a transparent page
    const src = url.searchParams.get('src')
    res.writeHead(200, { 'content-type': 'text/html' })
    return res.end(`<!doctype html><style>*{margin:0}html,body{background:transparent;overflow:hidden}img{display:block;width:100vw;height:100vh}</style><img src="/assets/${encodeURIComponent(src)}">`)
  }
  let file = path === '/splash.html' ? join(root, 'scripts', 'app-splash.html') : null
  if (path.startsWith('/assets/')) file = join(root, 'src', 'assets', normalize(path.slice(8)).replace(/^(\.\.[/\\])+/, ''))
  if (!file || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' })
  createReadStream(file).pipe(res)
})

const shoot = (url, w, h, scale, out, transparent) =>
  run(chrome, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', `--force-device-scale-factor=${scale}`,
    ...(transparent ? ['--default-background-color=00000000'] : []),
    `--window-size=${w},${h}`, '--virtual-time-budget=5000', `--screenshot=${out}`, url,
  ])

server.listen(0, '127.0.0.1', async () => {
  const { port } = server.address()
  try {
    for (const [dir, [w, h, k]] of Object.entries(ANDROID)) {
      // lay out at w/k × h/k dp, drawn s times larger in a window of at least 500 × 500
      const s = Math.max(1, 500 / (w / k), 500 / (h / k))
      const url = `http://127.0.0.1:${port}/splash.html?w=${w / k}&h=${h / k}&s=${s}`
      await shoot(url, Math.round(w * s / k), Math.round(h * s / k), k / s, join(res, dir, 'splash.png'))
    }
    console.log(`Wrote ${res}/drawable*/splash.png`)

    for (const [name, [src, pt, ratio]] of Object.entries(IOS)) {
      const dir = join(assets, `${name}.imageset`)
      mkdirSync(dir, { recursive: true })
      const file = `${name}@3x.png`
      // drawn at 3x, or larger and then shrunk if that's under 500 wide (Chrome won't open a narrower window)
      const w = Math.round(pt * 3), h = Math.round(pt * 3 * ratio), z = Math.max(1, 500 / w)
      const out = join(dir, file)
      await shoot(`http://127.0.0.1:${port}/part.html?src=${encodeURIComponent(src)}`, Math.round(w * z), Math.round(h * z), 1, out, true)
      if (z > 1) await run('sips', ['-z', String(h), String(w), out, '--out', out])
      writeFileSync(join(dir, 'Contents.json'), JSON.stringify({
        images: [{ idiom: 'universal', scale: '1x' }, { idiom: 'universal', scale: '2x' }, { filename: file, idiom: 'universal', scale: '3x' }],
        info: { author: 'xcode', version: 1 },
      }, null, 2) + '\n')
    }
    console.log(`Wrote ${assets}/Splash*.imageset`)
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  } finally {
    server.close()
  }
})
