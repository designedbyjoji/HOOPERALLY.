/**
 * Renders scripts/og-image.html to public/og.png (1200×630), the share preview for LINE / Facebook / X.
 * Needs Google Chrome installed. Usage: node scripts/og-image.mjs
 */
import { execFile } from 'node:child_process'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const out = join(root, 'public', 'og.png')
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

// /og.html → the template, /fonts/* → public/fonts, /assets/* → src/assets
const routes = { '/fonts/': join(root, 'public', 'fonts'), '/assets/': join(root, 'src', 'assets') }
const types = { '.html': 'text/html', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webp': 'image/webp' }

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let file = path === '/og.html' ? join(root, 'scripts', 'og-image.html') : null
  for (const [prefix, dir] of Object.entries(routes)) {
    if (path.startsWith(prefix)) file = join(dir, normalize(path.slice(prefix.length)).replace(/^(\.\.[/\\])+/, ''))
  }
  if (!file || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' })
  createReadStream(file).pipe(res)
})

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address()
  execFile(chrome, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--window-size=1200,630', '--virtual-time-budget=5000', `--screenshot=${out}`,
    `http://127.0.0.1:${port}/og.html`,
  ], (err) => {
    server.close()
    if (err) {
      console.error(err.message)
      process.exitCode = 1
    } else console.log(`Wrote ${out}`)
  })
})
