/**
 * Writes the search-engine landing pages for the 場邊工具 to public/tools/<slug>/index.html,
 * plus the overview at public/tools/index.html and public/sitemap.xml.
 * The app itself uses hash URLs that Google can't see, so each tool gets a plain page here that
 * explains it and links into the app (/#/<route>).
 * The pages wear the app's own look: the HOOPER./RALLY. wordmark, the tools' icons in glass circles
 * (rendered from src/components/Icons.tsx through Vite), the HOOPERALLY. | DbJ footer and its copyright.
 * Run: node scripts/tool-pages.mjs
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const SITE = 'https://hooperally.com'
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC = join(ROOT, 'public')
const LASTMOD = new Date().toISOString().slice(0, 10)

const TOOLS = [
  {
    slug: 'scoreboard',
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

const COPYRIGHT = '© 2026 Designed by Joji Co., Ltd. All Rights Reserved.'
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
    <meta property="og:image" content="${SITE}/og.png?v=6" />
    <meta property="og:locale" content="zh_TW" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="preload" href="/fonts/dela/100-00.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="/fonts/fonts.css" />
    <link rel="stylesheet" href="/tools/tools.css" />`
}

function header(current) {
  return `
    <header class="top">
      <a class="top-mark wordmark" href="/" aria-label="HOOPERALLY. 球聚首頁">HOOPER.<br />RALLY.</a>
      <nav class="top-nav" aria-label="網站">
        ${current === 'index' ? '<span class="chip chip-on" aria-current="page">場邊工具</span>' : '<a class="chip" href="/tools/">場邊工具</a>'}
        <a class="chip chip-solid" href="/">開啟 App</a>
      </nav>
    </header>`
}

const footer = `
    <footer class="foot">
      <div class="foot-marks">
        <a href="/" aria-label="HOOPERALLY. 球聚"><img class="foot-wordmark" src="/tools/assets/hooperally.svg" alt="HOOPERALLY." width="150" height="11" /></a>
        <span class="foot-divider" aria-hidden="true"></span>
        <a href="${INSTAGRAM}" rel="noopener" aria-label="Designed by Joji Co., Ltd 的 Instagram"><img class="foot-credit" src="/tools/assets/dbj.svg" alt="Designed by Joji Co., Ltd presents" width="110" height="34" /></a>
      </div>
      <p class="foot-links"><a href="/privacy.html">隱私權政策</a><a href="/terms.html">服務條款</a><a href="${INSTAGRAM}" rel="noopener">Instagram</a></p>
      <p class="foot-copy">${COPYRIGHT}</p>
    </footer>`

const access = (t) =>
  t.open
    ? '<span class="tag tag-open">免登入</span><span class="tag">免安裝</span>'
    : '<span class="tag">Google／LINE 登入</span><span class="tag">免安裝</span>'

function toolPage(t) {
  const l = LOOK[t.slug]
  const others = TOOLS.filter((o) => o !== t)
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
  <body>${header('tool')}
    <main class="wrap">
      <nav class="crumbs" aria-label="目前位置"><a href="/">HOOPERALLY.</a><span aria-hidden="true">/</span><a href="/tools/">場邊工具</a><span aria-hidden="true">/</span><span>${esc(l.sub)}</span></nav>
      <section class="hero">
        <div class="hero-mark">
          <span class="glass-circle glass-lg">${icon(t.slug, 1.7)}</span>
          <p class="lockup"><span class="wordmark">${esc(l.en)}</span><span class="lockup-sub">${esc(l.sub)}</span></p>
        </div>
        <div class="hero-text">
          <h1>${esc(t.name)}</h1>
          <p class="lead">${esc(t.lead)}</p>
          <div class="tags">${access(t)}</div>
          <a class="cta" href="/#${t.route}">開啟${esc(l.sub)}<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12 12 4M5.5 4H12v6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
          <p class="note">${t.open ? '手機、平板、電腦的瀏覽器都能開，資料只存在你的裝置上。' : '用 Google 或 LINE 帳號登入 HOOPERALLY. 球聚就能使用，手機、平板、電腦的瀏覽器都能開。'}</p>
        </div>
      </section>

      <h2 class="section-title">功能</h2>
      <ol class="features">
${t.features.map(([k, v], i) => `        <li><span class="num">${String(i + 1).padStart(2, '0')}</span><h3>${esc(k)}</h3><p>${esc(v)}</p></li>`).join('\n')}
      </ol>

      <h2 class="section-title">其他場邊工具</h2>
      <ul class="quick-actions">
${others.map((o) => `        <li><a class="quick-action" href="/tools/${o.slug}/"><span class="glass-circle">${icon(o.slug)}</span><span class="quick-label">${esc(LOOK[o.slug].sub)}</span></a></li>`).join('\n')}
      </ul>
    </main>${footer}
  </body>
</html>
`
}

function indexPage() {
  const title = '籃球場邊工具｜計分板、戰術板、分隊器、數據紀錄台｜HOOPERALLY. 球聚'
  const description =
    '一支手機搞定整場籃球比賽：線上計分板、戰術板、隨機分隊器、數據紀錄台、比賽錄影計分條與球員卡生成器，打開瀏覽器就能用。'
  return `${head({ title, description, path: '/tools/' })}
  </head>
  <body>${header('index')}
    <main class="wrap">
      <section class="hero hero-index">
        <p class="lockup"><span class="wordmark">SIDELINE TOOLS</span><span class="lockup-sub">場邊工具</span></p>
        <h1>籃球場邊工具</h1>
        <p class="lead">從賽前分隊、場上計分與講戰術，到賽後的數據與影片，一支手機搞定整晚比賽。</p>
        <div class="tags"><span class="tag tag-open">計分版、戰術版、分隊器免登入</span><span class="tag">全部免安裝</span></div>
      </section>
      <ul class="tool-cards">
${TOOLS.map((t) => `        <li>
          <a class="tool-card" href="/tools/${t.slug}/">
            <span class="glass-circle">${icon(t.slug)}</span>
            <span class="lockup"><span class="wordmark">${esc(LOOK[t.slug].en)}</span><span class="lockup-sub">${esc(LOOK[t.slug].sub)}</span></span>
            <span class="tool-card-text"><strong>${esc(t.name)}</strong>${esc(t.lead)}</span>
            <span class="tags">${access(t)}</span>
          </a>
        </li>`).join('\n')}
      </ul>
    </main>${footer}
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

function write(rel, text) {
  const file = join(PUBLIC, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
  console.log('wrote', rel)
}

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
write('tools/index.html', indexPage())
for (const t of TOOLS) write(`tools/${t.slug}/index.html`, toolPage(t))
write('sitemap.xml', sitemap())
