/**
 * Renders scripts/app-icon.html into the iOS and Android app icons:
 *   ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png       1024×1024, no transparency (App Store rule)
 *   …/AppIcon.appiconset/AppIcon-dark.png, AppIcon-tinted.png                 for iOS's dark and tinted home screens.
 *     The dark one is the same red icon: given none, iOS makes its own by turning the red black.
 *   android/app/src/main/res/mipmap-* /ic_launcher.png, ic_launcher_round.png  48–192px, phones before Android 8
 *   android/app/src/main/res/mipmap-* /ic_launcher_foreground.png              108–432px, adaptive icon (on #641919)
 * Needs Google Chrome installed; resizes with macOS sips. Usage: node scripts/app-icon.mjs
 */
import { execFile } from 'node:child_process'
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, normalize, resolve } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const root = resolve(import.meta.dirname, '..')
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const res = join(root, 'android', 'app', 'src', 'main', 'res')
const iosDir = join(root, 'ios', 'App', 'App', 'Assets.xcassets', 'AppIcon.appiconset')

// launcher icon is 48dp, the adaptive layer 108dp
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }

const types = { '.html': 'text/html', '.svg': 'image/svg+xml' }
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let file = path === '/icon.html' ? join(root, 'scripts', 'app-icon.html') : null
  if (path.startsWith('/assets/')) file = join(root, 'src', 'assets', normalize(path.slice(8)).replace(/^(\.\.[/\\])+/, ''))
  if (!file || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' })
  createReadStream(file).pipe(res)
})

async function shoot(port, variant, out) {
  await run(chrome, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--default-background-color=00000000', '--window-size=1024,1024', '--virtual-time-budget=5000',
    `--screenshot=${out}`, `http://127.0.0.1:${port}/icon.html?${variant}`,
  ])
}

const resize = (from, px, to) => run('sips', ['-z', String(px), String(px), from, '--out', to])

server.listen(0, '127.0.0.1', async () => {
  const { port } = server.address()
  const tmp = mkdtempSync(join(tmpdir(), 'app-icon-'))
  try {
    const full = join(tmp, 'full.png'), round = join(tmp, 'round.png'), fg = join(tmp, 'fg.png'), tinted = join(tmp, 'tinted.png')
    await shoot(port, '', full)
    await shoot(port, 'round', round)
    await shoot(port, 'fg', fg)
    await shoot(port, 'tinted', tinted)

    // iOS: the App Store refuses icons with an alpha channel, so pass them through JPEG once to drop it
    const opaque = async (from, name) => {
      const jpg = join(tmp, `${name}.jpg`)
      await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '100', from, '--out', jpg])
      await run('sips', ['-s', 'format', 'png', jpg, '--out', join(iosDir, name)])
    }
    await opaque(full, 'AppIcon-512@2x.png')
    await opaque(full, 'AppIcon-dark.png')
    await opaque(tinted, 'AppIcon-tinted.png')
    console.log(`Wrote ${iosDir}/AppIcon-*.png`)

    for (const [name, k] of Object.entries(DENSITIES)) {
      const dir = join(res, `mipmap-${name}`)
      await resize(full, 48 * k, join(dir, 'ic_launcher.png'))
      await resize(round, 48 * k, join(dir, 'ic_launcher_round.png'))
      await resize(fg, 108 * k, join(dir, 'ic_launcher_foreground.png'))
    }
    console.log(`Wrote ${res}/mipmap-*/ic_launcher*.png`)
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  } finally {
    rmSync(tmp, { recursive: true, force: true })
    server.close()
  }
})
