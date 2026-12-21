/**
 * Writes the search-engine landing pages for the 場邊工具 to tools/<slug>/index.html, plus the overview
 * at tools/index.html (both built by Vite as extra pages, see vite.config.ts) and public/sitemap.xml.
 * The app itself uses hash URLs that Google can't see, so each tool gets a plain page here that
 * explains it and links into the app (/#/<route>).
 * Every word is plain HTML here; src/tools/main.tsx adds the moving parts: the About page's live preview
 * of each tool (in place of its icon) and the overview's gallery. The pages wear the app's own look:
 * the HOOPER./RALLY. wordmark, the tools' icons in glass circles (rendered from src/components/Icons.tsx
 * through Vite), the HOOPERALLY. | DbJ footer and its copyright.
 * Run: node scripts/tool-pages.mjs
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const SITE = 'https://hooperally.com'
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC = join(ROOT, 'public')
// Taiwan's date (sv-SE formats as YYYY-MM-DD); toISOString() is UTC, a day behind before 8 am here.
const LASTMOD = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' })

const TOOLS = [
  {
    slug: 'scoreboard',
    tagline: '場邊一放，就是正式計分台。',
    open: true,
    route: '/scoreboard',
    name: '籃球計分板',
    short: '計分板',
    title: '線上籃球計分板｜24 秒進攻計時、比賽計時',
    description:
      '免安裝的手機籃球計分板：點一下加分、長按扣分，內建比賽計時與 24 秒進攻計時，最後 10 秒顯示到小數點，重新整理或手機鎖屏也不會遺失比分。',
    lead: '把手機放在場邊就是一台高對比的籃球計分板。點一下球隊那半邊加一分，長按扣回一分，比賽時間和進攻計時同步跑。',
    features: [
      ['點擊加分、長按扣分', '兩隊各佔半個螢幕，從場上遠遠看也看得清楚，按錯了長按就能扣回。'],
      ['比賽計時', '點時間可以直接輸入分鐘或「分:秒」，暫停、繼續、重設都在一個按鈕上。'],
      ['24 秒進攻計時', '跟著比賽時間一起跑，點一下重回 24 秒，也能開啟 14 秒的二次進攻重設，秒數可自訂。'],
      ['像正式計分板的最後 10 秒', '剩不到 10 秒時，比賽時間與進攻計時都會顯示到小數點後一位。'],
      ['不怕重新整理', '比分和時間都存在手機裡，重新整理頁面或手機鎖屏都不會歸零。'],
    ],
  },
  {
    slug: 'tactics-board',
    tagline: '暫停三十秒，戰術講清楚。',
    open: true,
    route: '/clipboard',
    name: '籃球戰術板',
    short: '戰術板',
    title: '線上籃球戰術板｜擺位置、畫跑位、錄成影片',
    description:
      '手機上的籃球戰術板：全場球場與兩隊各五名球員，拖曳擺位、用畫筆畫出跑位、傳球、運球與掩護，還能邊講解邊錄成影片分享給隊友。',
    lead: '暫停時拿出手機就能講戰術。把兩隊的球員拖到球場上，畫出跑位路線，還能一邊講解一邊錄成影片傳給隊友。',
    features: [
      ['全場球場、兩隊各五人', '把球員從場邊拖到球場任何位置，不需要時再收回場邊。'],
      ['戰術畫筆', '在球場上畫出跑位、傳球、運球、掩護等戰術線條，一看就懂。'],
      ['邊講解邊錄影', '連同麥克風一起把戰術板錄成影片，可以存下來或直接分享。'],
      ['直式、橫式都好用', '手機直拿是直式球場，在平板或電腦上會自動轉成橫式全場。'],
      ['自動保存', '球員位置會留在手機裡，下次打開還是上次擺好的樣子。'],
    ],
  },
  {
    slug: 'team-picker',
    tagline: '不用猜拳，一鍵公平分隊。',
    open: true,
    route: '/teams',
    name: '隨機分隊器',
    short: '分隊器',
    title: '籃球隨機分隊器｜一鍵公平分 2 到 8 隊',
    description:
      '打球前不用再猜拳分隊：輸入球友名字，一鍵隨機分成 2 到 8 隊，點一下就能把人換到別隊，也能直接匯入 HOOPERALLY. 球局裡已加入的球友。',
    lead: '人到齊了要分隊？把名字輸進去，一鍵隨機分好隊伍，不滿意再微調，省下場邊猜拳的時間。',
    features: [
      ['快速建立名單', '一次輸入多位球友，名字之間用逗號隔開就好。'],
      ['分成 2 到 8 隊', '三對三、全場五對五或多隊輪流上場都適用，隊伍依序命名為 Team A、Team B…'],
      ['點一下換隊', '兩隊時點球員直接換到另一隊；隊伍更多時再選要換到哪一隊。'],
      ['匯入球局名單', '從 HOOPERALLY. 球局直接帶入已加入的球友，連大頭貼一起顯示。'],
      ['自動保存', '名單和分隊結果都會留在手機裡。'],
    ],
  },
  {
    slug: 'stat-sheet',
    tagline: '業餘比賽，也有完整 Box Score。',
    route: '/stats',
    name: '籃球數據紀錄台',
    short: '紀錄台',
    title: '籃球數據紀錄台｜即時 Box Score、匯出 PDF',
    description:
      '在手機上即時記錄籃球比賽數據：得分、命中率、籃板、助攻、抄截、阻攻、失誤、犯規與 +/-，自動產生 Box Score、逐球紀錄與分節比分，依 FIBA 規則計算團隊犯規與暫停，可匯出 PDF。',
    lead: '業餘比賽也能有完整的 Box Score。點球員、再點他做了什麼，紀錄台就幫你算好每個人的數據。',
    features: [
      ['完整個人數據', '上場時間、得分、兩分／三分／罰球命中、進攻與防守籃板、助攻、抄截、阻攻、失誤、犯規、+/-、效率值與真實命中率。'],
      ['記錄很快', '進球後會問誰助攻、沒進問誰搶到籃板、抄截後問誰失誤，一連串的動作一次記完。'],
      ['快攻、禁區、二次進攻', '進球可加上標記，比賽結束能比較兩隊的快攻、禁區、二次進攻與板凳得分。'],
      ['依 FIBA 規則', '單節第 5 次團隊犯規開始罰球、個人 5 犯畢業，暫停次數依上下半場與延長賽計算。'],
      ['復原與匯出 PDF', '記錯了可以復原或刪掉那一球，所有數據自動重算；比賽結束能把數據匯出成 PDF。'],
    ],
  },
  {
    slug: 'game-recorder',
    tagline: '錄下來的，就是轉播畫面。',
    route: '/gamecam',
    name: '籃球賽事錄影',
    short: '賽事錄影',
    title: '籃球比賽錄影＋計分條｜手機錄影直接帶比分',
    description:
      '用手機錄籃球比賽，畫面下方直接帶即時計分條（scorebug）：比分、節次、比賽時間、進攻計時與暫停次數邊錄邊更新，錄完的影片就像轉播畫面，不用後製。',
    lead: '手機橫拿對著球場，畫面下方就有一條像轉播一樣的計分條。邊錄邊記分，錄完的影片直接帶比分，不必再後製。',
    features: [
      ['計分條直接錄進影片', '比分、節次、比賽時間、進攻計時和暫停次數都會出現在錄好的影片裡。'],
      ['邊錄邊記分', '點比分加一、長按扣一；點時間開始或暫停；點節次換下一節。'],
      ['多種計分條樣式', '可以切換不同的計分條樣式，並設定比賽名稱、賽制與要顯示的項目。'],
      ['自訂賽制', '單節時間、進攻秒數與進攻時間重跑方式都能自己設定。'],
    ],
  },
  {
    slug: 'player-card',
    tagline: '把自己，做成一張球員卡。',
    route: '/card',
    name: '籃球球員卡生成器',
    short: '球員卡生成器',
    title: '籃球球員卡生成器｜做一張自己的正反面球卡',
    description:
      '把自己做成一張籃球球員卡：放上實戰照片、球隊 Logo 與配色，背面加上大頭照、背號、個人簡介、簽名與賽季數據，一鍵存成正反兩面的圖片。',
    lead: '打球的人都該有一張自己的球卡。選模板、放照片、填上背號和數據，做出一張正反兩面的專屬球員卡。',
    features: [
      ['正反兩面', '正面是實戰照片、球隊 Logo 與名字，背面是大頭照、球隊、背號、個人簡介與賽季數據。'],
      ['多種模板與球隊配色', '挑一個模板，再用最多三種球隊顏色配色。'],
      ['手寫簽名', '用手指或滑鼠在卡片上簽名。'],
      ['存成圖片', '一鍵把正反兩面存成圖片，分享到 IG 或 LINE。'],
      ['照片留在你的手機', '製作過程都在你的裝置上完成，照片不會上傳到伺服器。'],
    ],
  },
]

/** How each tool looks in the app: its header (wordmark + 中文) and its 主頁 icon at the size Home draws it. */
const LOOK = {
  scoreboard: { en: 'SCOREBOARD', sub: '計分版', icon: 'FigmaScoreboard', w: 34, h: 29 },
  'tactics-board': { en: 'CLIPBOARD', sub: '戰術版', icon: 'FigmaTactics', w: 32, h: 32 },
  'team-picker': { en: 'TEAM SPLIT', sub: '分隊器', icon: 'IconTeamSplit', w: 36, h: 33 },
  'stat-sheet': { en: "SCORER'S TABLE", sub: '紀錄台', icon: 'IconStats', w: 32, h: 32 },
  'game-recorder': { en: 'GAME CAM', sub: '賽事錄影', icon: 'IconVideoCam', w: 40, h: 31 },
  'player-card': { en: 'HOOPER CARD', sub: '球員卡生成器', icon: 'IconPlayerCard', w: 27, h: 37 },
}

const COPYRIGHT = '© 2026 Designed by Joji. All Rights Reserved.'
const INSTAGRAM = 'https://www.instagram.com/jojicoltd/'

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** the tool's icon as Home draws it, `scale` times bigger */
let Icons
function icon(slug, scale = 1) {
  const l = LOOK[slug]
  return renderToStaticMarkup(createElement(Icons[l.icon], { width: Math.round(l.w * scale), height: Math.round(l.h * scale) }))
}

function head({ title, description, path }) {
  const url = SITE + path
  return `<!doctype html>
<html lang="zh-Hant-TW">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <link rel="icon" href="/favicon.ico" sizes="48x48" />
    <link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <meta name="theme-color" content="#641919" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="HOOPERALLY. 球聚" />
    <meta property="og:url" content="${url}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:image" content="${SITE}/og.png?v=7" />
    <meta property="og:locale" content="zh_TW" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="preload" href="/fonts/dela/100-00.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="/fonts/fonts.css" />`
}

/** a bar like the app's page headers (its colour, a hairline and a shadow under it):
    the HOOPERALLY. / SIDELINE TOOLS mark left, the button into the app right */
/** HOOPERALLY. over SIDELINE TOOLS: the mark of these pages, top left (links to the overview) */
const brand = (current) =>
  `      <a class="tl-brand" href="/tools/"${current ? ' aria-current="page"' : ''}><img src="/tools/assets/sideline-tools.svg" alt="HOOPERALLY. SIDELINE TOOLS" width="${MARK.w}" height="${MARK.h}" /></a>`

const header = (left) => `
    <header class="tl-top">
${left}
      <a class="tl-chip" href="/">開啟 HOOPERALLY.</a>
    </header>`

const footer = `
    <footer class="tl-foot">
      <div class="tl-foot-marks">
        <a href="/" aria-label="HOOPERALLY. 球聚"><img class="tl-foot-wordmark" src="/tools/assets/hooperally.svg" alt="HOOPERALLY." width="150" height="11" /></a>
        <span class="tl-foot-divider" aria-hidden="true"></span>
        <a href="${INSTAGRAM}" rel="noopener" aria-label="Designed by Joji 的 Instagram"><img class="tl-foot-credit" src="/tools/assets/dbj.svg" alt="Designed by Joji presents" width="82" height="34" /></a>
      </div>
      <p class="tl-foot-links"><a href="/privacy.html">隱私權政策</a><a href="/terms.html">服務條款</a><a href="${INSTAGRAM}" rel="noopener">Instagram</a></p>
      <p class="tl-foot-copy">${COPYRIGHT}</p>
    </footer>`

const SCRIPT = '\n    <script type="module" src="/src/tools/main.tsx"></script>'

const ARROW = '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12 12 4M5.5 4H12v6.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const CHEVRON = '<svg width="8" height="13" viewBox="0 0 8 13" aria-hidden="true"><path d="m1.5 1.5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'

/** the tagline, broken after its comma */
const tagline = (t) => esc(t.tagline).replace('，', '，<br />')

const lockup = (slug, tag = 'p') =>
  `<${tag} class="tl-lockup"><span class="wordmark">${esc(LOOK[slug].en)}</span><span class="tl-lockup-sub">${esc(LOOK[slug].sub)}</span></${tag}>`

/** where the live preview goes; until the script runs (and for search engines) the tool's icon */
const stage = (slug) =>
  `<div class="tl-stage art-kit" inert><div class="tl-demo tl-demo-${slug}" data-demo="${slug}"><span class="glass-circle tl-fallback">${icon(slug, 1.6)}</span></div></div>`

function toolPage(t) {
  const l = LOOK[t.slug]
  const crumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'HOOPERALLY. 球聚', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: '場邊工具', item: SITE + '/tools/' },
      { '@type': 'ListItem', position: 3, name: t.short, item: `${SITE}/tools/${t.slug}/` },
    ],
  }
  return `${head({ title: `${t.title}｜HOOPERALLY. 球聚`, description: t.description, path: `/tools/${t.slug}/` })}
    <script type="application/ld+json">${JSON.stringify(crumbs)}</script>
  </head>
  <body class="tl">${header(brand(false))}
    <main class="tl-wrap">
      <nav class="tl-switch" aria-label="切換場邊工具">
        <ul>
${TOOLS.map((o) => `          <li><a class="tl-switch-item" href="/tools/${o.slug}/"${o === t ? ' aria-current="page"' : ''}><span class="glass-circle">${icon(o.slug)}</span><span class="tl-switch-label">${esc(LOOK[o.slug].sub)}</span></a></li>`).join('\n')}
        </ul>
      </nav>
      <section class="tl-hero">
        <div class="tl-hero-copy">
          ${lockup(t.slug)}
          <h1 class="tl-display">${tagline(t)}</h1>
          <p class="tl-lead">${esc(t.lead)}</p>
          <a class="tl-cta" href="/#${t.route}">開啟${esc(l.sub)}${ARROW}</a>
        </div>
        ${stage(t.slug)}
      </section>

      <h2 class="tl-section">功能</h2>
      <ol class="tl-features">
${t.features.map(([k, v], i) => `        <li><span class="tl-num">${String(i + 1).padStart(2, '0')}</span><h3>${esc(k)}</h3><p>${esc(v)}</p></li>`).join('\n')}
      </ol>

    </main>${footer}${SCRIPT}
  </body>
</html>
`
}

function indexPage() {
  const title = '籃球場邊工具｜計分板、戰術板、分隊器、數據紀錄台｜HOOPERALLY. 球聚'
  const description =
    '一支手機搞定整場籃球比賽：線上計分板、戰術板、隨機分隊器、數據紀錄台、比賽錄影計分條與球員卡生成器，打開瀏覽器就能用。'
  const n = TOOLS.length
  return `${head({ title, description, path: '/tools/' })}
  </head>
  <body class="tl">${header(brand(true))}
    <main>
      <section class="tl-intro tl-wrap">
        <h1 class="tl-display">籃球場邊工具</h1>
        <p class="tl-lead">從賽前分隊、場上計分與講戰術，到賽後的數據與影片，一支手機搞定整晚比賽。</p>
      </section>

      <section class="tg" data-gallery aria-roledescription="carousel" aria-label="場邊工具">
        <div class="tg-track" tabindex="0">
${TOOLS.map((t, i) => `          <article class="tg-slide${i ? '' : ' is-active'}" aria-roledescription="slide" aria-label="${i + 1} / ${n}：${esc(LOOK[t.slug].sub)}">
            <div class="tg-copy">
              ${lockup(t.slug)}
              <h2 class="tg-title">${tagline(t)}</h2>
              <p class="tg-text">${esc(t.lead)}</p>
                  <div class="tg-links">
                <a class="tl-cta tl-cta-sm" href="/#${t.route}">開啟${esc(LOOK[t.slug].sub)}${ARROW}</a>
                <a class="tl-more" href="/tools/${t.slug}/">了解${esc(t.name)}${CHEVRON}</a>
              </div>
            </div>
            ${stage(t.slug)}
          </article>`).join('\n')}
        </div>
        <div class="tg-controls">
          <div class="tg-dots" role="group" aria-label="選擇工具">
${TOOLS.map((t, i) => `            <button type="button" class="tg-dot${i ? '' : ' is-active'}" aria-label="${esc(LOOK[t.slug].sub)}"><span class="tg-fill"></span></button>`).join('\n')}
          </div>
          <button type="button" class="tg-play" data-state="pause" aria-label="暫停自動播放">
            <svg class="tg-i-play" width="16" height="18" viewBox="0 0 16 18" aria-hidden="true"><path d="M2 1.8v14.4c0 .8.9 1.3 1.6.9l11.3-7.2c.6-.4.6-1.3 0-1.7L3.6.9C2.9.5 2 1 2 1.8Z" fill="currentColor"/></svg>
            <svg class="tg-i-pause" width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><rect x="1" y="0" width="4.2" height="16" rx="1.4" fill="currentColor"/><rect x="8.8" y="0" width="4.2" height="16" rx="1.4" fill="currentColor"/></svg>
            <svg class="tg-i-replay" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3.2 9a5.8 5.8 0 1 0 1.9-4.3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M2.4 1.8v4.6h4.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
      </section>
    </main>${footer}${SCRIPT}
  </body>
</html>
`
}

function sitemap() {
  const paths = ['/', '/tools/', ...TOOLS.map((t) => `/tools/${t.slug}/`), '/privacy.html', '/terms.html']
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((p) => `  <url>\n    <loc>${SITE}${p}</loc>\n    <lastmod>${LASTMOD}</lastmod>\n  </url>`).join('\n')}
</urlset>
`
}

/**
 * Sets an SVG's viewBox (and height) to the box its shapes cover, read from its rects and its paths' absolute
 * M / L / H / V / C points (a curve's control points count too, which can only make the box a little larger).
 */
function trimSvg(svg) {
  const xs = []
  const ys = []
  for (const [, x, y, w, h] of svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)) {
    xs.push(+x, +x + +w)
    ys.push(+y, +y + +h)
  }
  for (const [, d] of svg.matchAll(/ d="([^"]+)"/g)) {
    let cmd = ''
    let pair = []
    for (const t of d.match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g)) {
      if (/[A-Za-z]/.test(t)) {
        if (/[a-z]/.test(t)) throw new Error('trimSvg: relative path commands are not supported')
        cmd = t
        pair = []
      } else if (cmd === 'H') xs.push(+t)
      else if (cmd === 'V') ys.push(+t)
      else if ((pair = [...pair, +t]).length === 2) {
        xs.push(pair[0])
        ys.push(pair[1])
        pair = []
      }
    }
  }
  const x = Math.floor(Math.min(...xs))
  const y = Math.floor(Math.min(...ys))
  const w = Math.ceil(Math.max(...xs)) - x
  const h = Math.ceil(Math.max(...ys)) - y
  return { w, h, svg: svg.replace(/width="[\d.]+" height="[\d.]+" viewBox="[^"]+"/, `width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}"`) }
}

function write(rel, text, base = PUBLIC) {
  const file = join(base, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
  console.log('wrote', rel)
}

const MARK = trimSvg(readFileSync(join(ROOT, 'src/assets/Sideline Tools.svg'), 'utf8'))

// Icons.tsx imports SVG files with ?raw, so load it the way the app does: through Vite.
const vite = await createServer({ root: ROOT, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' })
try {
  Icons = await vite.ssrLoadModule('/src/components/Icons.tsx')
} finally {
  await vite.close()
}

mkdirSync(join(PUBLIC, 'tools/assets'), { recursive: true })
copyFileSync(join(ROOT, 'src/assets/HOOPERALLY..svg'), join(PUBLIC, 'tools/assets/hooperally.svg'))
copyFileSync(join(ROOT, 'src/assets/DBJ.svg'), join(PUBLIC, 'tools/assets/dbj.svg'))
copyFileSync(join(ROOT, 'src/assets/court.webp'), join(PUBLIC, 'tools/assets/court.webp'))
// the HOOPERALLY. / SIDELINE TOOLS mark, its viewBox trimmed to what is drawn (the file has space above and below)
writeFileSync(join(PUBLIC, 'tools/assets/sideline-tools.svg'), MARK.svg)
write('tools/index.html', indexPage(), ROOT)
for (const t of TOOLS) write(`tools/${t.slug}/index.html`, toolPage(t), ROOT)
write('sitemap.xml', sitemap())
