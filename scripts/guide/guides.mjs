/**
 * What happens in each 使用說明 video: `route` is the page it starts on, `db` / `storage` what is already
 * there, `run` the taps and captions. Keep captions to one line (16 characters or so).
 * The names, titles and texts in the app itself are in src/lib/guides.ts, by the same ids.
 */
const DAY = 86_400_000
const HOUR = 3_600_000
/**
 * The videos all happen on the next Thursday at 18:00, whenever they are recorded: `now()` is that time,
 * and record.mjs moves the page's own clock by SHIFT.
 */
const scene = new Date()
scene.setDate(scene.getDate() + ((4 - scene.getDay() + 7) % 7 || 7))
scene.setHours(18, 0, 0, 0)
export const SHIFT = scene.getTime() - Date.now()
export const now = () => Date.now() + SHIFT
const pad = (n) => String(n).padStart(2, '0')
const at = (ms) => {
  const d = new Date(now() + ms)
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:00` }
}

/** Made-up players. */
const player = (id, displayName, positions, intensity, avatarHue, stats) => ({
  id, handle: id, displayName, provider: 'line', providerId: id, profileComplete: true, gender: 'other', height: 180, weight: 75,
  positions, intensity, showBasicInfo: false, avatarHue, createdAt: now() - 90 * DAY,
  stats: { friends: 12, games: 18, wins: 10, losses: 8, ...stats },
})
export const PLAYERS = [
  player('kai', '阿凱', ['G'], 'mid', 200), player('jay', '小傑', ['F'], 'mid', 340), player('jun', '大鈞', ['C'], 'high', 120),
  player('yu', '小宇', ['G', 'F'], 'low', 40), player('max', 'Max', ['F'], 'mid', 270), player('hao', '阿豪', ['G'], 'mid', 160),
]
export const COURTS = [
  { id: 'demo-a', name: '大安森林公園籃球場', address: '臺北市大安區新生南路二段 1 號', lat: 25.0297, lng: 121.5357, indoor: false, hue: 20, saves: 3 },
  { id: 'demo-b', name: '青年公園籃球場', address: '臺北市萬華區水源路 199 號', lat: 25.0236, lng: 121.5057, indoor: false, hue: 200, saves: 2 },
  { id: 'demo-c', name: '新生公園籃球場', address: '臺北市中山區新生北路三段', lat: 25.07, lng: 121.5303, indoor: false, hue: 100, saves: 2 },
]
const game = (id, title, hostId, courtId, start, more) => ({
  id, title, hostId, courtId, date: at(start).date, startTime: at(start).time, endTime: at(start + 2 * HOUR).time, intensity: 'mid', capacity: 10, fee: 0, notes: '',
  playerIds: [hostId], createdAt: now() - 2 * DAY, ...more,
})
const GAMES = [
  game('g-near', '週末早場全場', 'kai', 'demo-a', 38 * HOUR, { fee: 100, playerIds: ['kai', 'jay', 'jun', 'yu', 'max'] }),
  game('g-low', '輕鬆投籃局', 'yu', 'demo-b', 25 * HOUR, { intensity: 'low', capacity: 8, playerIds: ['yu', 'hao', 'max'] }),
  game('g-high', '高強度半場', 'jun', 'demo-c', 50 * HOUR, { intensity: 'high', capacity: 6, playerIds: ['jun', 'jay'] }),
]
const friends = (me, ...ids) => ids.map((id, i) => ({ key: [me, id].sort().join('|'), from: id, to: me, status: 'accepted', at: 1, acceptedAt: i + 1 }))
const SPLIT = (() => {
  const roster = ['小傑', '阿凱', '大鈞', '小宇', 'Max', '阿豪', '小林', 'Leo', '阿德', '小陳'].map((name, i) => ({ id: 's' + i, name }))
  return { roster, count: 2, teams: [roster.slice(0, 5).map((p) => p.id), roster.slice(5).map((p) => p.id)] }
})()

export const GUIDES = {
  'find-game': {
    route: '/explore',
    db: () => ({ games: GAMES }),
    async run({ say, tap, wait, btn, sheetBtn }) {
      await say('上拉列表，查看附近球局')
      await tap('.gmap-sheet-top'); await wait(1500)
      await say('可以依距離或時間排序')
      await tap('.sort-btn'); await wait(900)
      await tap(btn('時間最早')); await wait(1300)
      await say('點箭頭，查看人數與費用')
      await tap('.mg-toggle'); await wait(1700)
      await say('點球局名稱，查看詳細資訊')
      await tap('.mg-title a'); await wait(2000)
      await say('按「加入球局」報名')
      await tap(btn('加入球局')); await wait(1200)
      await tap(sheetBtn('加入球局')); await wait(3600)
      await say('有問題可以聯絡發起人')
      await wait(1500)
    },
  },
  'create-game': {
    route: '/create',
    db: () => ({ favoriteCourts: [{ courtId: 'demo-a', isDefault: false, createdAt: 1 }, { courtId: 'demo-b', isDefault: false, createdAt: 2 }] }),
    async run({ say, tap, type, wait }) {
      const ok = 'button.pill-btn[type=submit]'
      await say('先為球局取一個名稱')
      await tap('.title-input'); await wait(300)
      await type('週五下班打球', 170); await wait(700)
      await say('選好日期與時間')
      await wait(500)
      await tap(ok); await wait(1700)
      await say('搜尋球場，或點收藏球場')
      await tap('.fav-chip'); await wait(1700)
      await tap(ok); await wait(1000)
      await say('私人球局只有好友看得到')
      await tap('[role=switch][aria-label="私人球局"]'); await wait(1300)
      await tap('[role=switch][aria-label="私人球局"]'); await wait(700)
      await say('設定人數上限與費用')
      await tap('[aria-label="增加人數"]'); await wait(200)
      await tap('[aria-label="增加人數"]'); await wait(600)
      await tap('[role=switch][aria-label="收取費用"]'); await wait(400)
      await tap('[aria-label="每人費用（元）"]'); await wait(200)
      await type('100', 200); await wait(700)
      await say('選擇競技強度：低、中、高')
      await tap('.intensity-dot.i-low'); await wait(700)
      await tap('.intensity-dot.i-mid'); await wait(700)
      await tap(ok); await wait(1000)
      await say('點任一項目都能修改')
      await wait(700)
      await say('按「建立球局」就完成了')
      await tap(ok); await wait(5000)
    },
  },
  records: {
    route: '/me/records',
    db: (me) => ({
      games: [
        game('g-soon', '下班打球團', 'kai', 'demo-a', 2 * HOUR, { playerIds: ['kai', me.id, 'jay', 'jun', 'yu', 'max'] }),
        game('g-done', '週三夜間球局', me.id, 'demo-b', -22 * HOUR, { playerIds: [me.id, 'kai', 'jay', 'hao'] }),
        game('g-old', '河濱晨間球局', 'jun', 'demo-c', -82 * HOUR, { playerIds: ['jun', me.id, 'max'] }),
      ],
      results: [{ userId: me.id, gameId: 'g-old', result: 'loss' }],
      ratedGames: ['g-done', 'g-old'],
    }),
    async run({ say, tap, wait, go }) {
      await say('報名的球局會顯示開打倒數')
      await wait(1700)
      await say('打完後，按 W 或 L 回報勝敗')
      await tap('[aria-label="勝"]'); await wait(2000)
      await say('按錯了？再按一次就能清除')
      await tap('.wl-mark.win'); await wait(1000)
      await tap('[aria-label="勝"]'); await wait(1700)
      await say('戰績會累計到個人檔案')
      await go('/me'); await wait(3000)
    },
  },
  scoreboard: {
    route: '/scoreboard',
    lightPage: true,
    async run({ say, tap, hold, type, key, wait, sheetBtn }) {
      await say('點一下球隊的區域，加 1 分')
      await tap('.sb-half.away'); await wait(450)
      await tap('.sb-half.away'); await wait(450)
      await tap('.sb-half.home'); await wait(1000)
      await say('按錯了？長按扣回 1 分')
      await hold('.sb-half.away'); await wait(1200)
      await say('點播放鍵，開始比賽計時')
      await tap('.sb-play'); await wait(2400)
      await say('換球權時，點紅色小錶重跑')
      await tap('[aria-label^="小錶"][aria-label*="點一下重跑"]'); await wait(1800)
      await say('暫停後，點時間可以修改')
      await tap('.sb-play'); await wait(800)
      await tap('.sb-time'); await wait(800)
      await key('ControlOrMeta+A'); await type('10', 220); await wait(400)
      await key('Enter'); await wait(1200)
      await say('打完一場，點右上角「歸零」')
      await tap('.sb-reset-scores'); await wait(900)
      await tap(sheetBtn('歸零')); await wait(1500)
    },
  },
  clipboard: {
    route: '/clipboard',
    lightPage: true,
    storage: () => ({ 'hooperally.clipboard': { board: { t1: [null, null, null, null, null], t2: [null, null, null, null, null] }, open: { t1: true, t2: true }, lines: [] } }),
    async run({ say, tap, drag, wait, spot }) {
      const court = (x, y) => spot('.cb-court', x, y)
      await say('把球員拖到球場上')
      await drag('.cb-piece.in-pill.t1 >> nth=0', court(0.68, 0.3)); await wait(250)
      await drag('.cb-piece.in-pill.t1 >> nth=0', court(0.2, 0.22)); await wait(250)
      await drag('.cb-piece.in-pill.t2 >> nth=0', court(0.5, 0.24)); await wait(700)
      await say('點畫筆，選擇線條種類')
      await tap('.cb-pen-main'); await wait(1200)
      await tap('.cb-pen-menu button >> nth=0'); await wait(600)
      await say('直接在球場上畫出跑位')
      await drag(court(0.24, 0.24), court(0.44, 0.1)); await wait(500)
      await tap('.cb-pen-main'); await wait(700)
      await tap('.cb-pen-menu button >> nth=1'); await wait(400)
      await drag(court(0.63, 0.27), court(0.47, 0.12)); await wait(900)
      await say('點十字鍵，回到移動球員')
      await tap('[aria-label="移動"]'); await wait(500)
      await drag('.cb-court > .cb-piece.t1 >> nth=1', court(0.42, 0.1)); await wait(900)
      await say('按錄影鍵，邊講解邊錄影')
      await tap('.cb-rec'); await wait(4300)
      await drag('.cb-court > .cb-piece.t1 >> nth=0', court(0.7, 0.3)); await wait(900)
      await tap('.cb-rec'); await wait(1200)
      await say('錄完可以儲存或分享')
      await wait(1800)
    },
  },
  stats: {
    route: '/stats',
    lightPage: true,
    storage: () => ({ 'hooperally.teamsplit': SPLIT }),
    async run({ say, tap, point, wait, btn }) {
      await say('選擇記錄兩隊，或只記一隊')
      await tap('.st-mode-opts button >> nth=1'); await wait(1300)
      await say('可以直接匯入分隊器名單')
      await tap('.st-split-pill'); await wait(2300)
      await say('按「開始記錄」')
      await tap(btn('開始記錄')); await wait(1300)
      await say('點播放鍵，開始計時')
      await tap('.st-play'); await wait(1100)
      await say('先點球員，再點動作')
      await tap('.st-chip >> nth=0'); await wait(700)
      await tap('.st-act.make >> nth=0'); await wait(1100)
      await say('接著選擇助攻的球員')
      await tap('.st-chip.ask >> nth=1'); await wait(1300)
      await say('記錯了可以按「復原」')
      await tap('.st-act.undo'); await wait(1300)
      await say('個人數據會自動統計')
      await tap(btn('個人數據', 'tab')); await wait(2300)
      await say('比賽結束後，匯出 PDF 分享')
      await point('.st-head-pdf'); await wait(2000)
    },
  },
  gamecam: {
    route: '/gamecam',
    camera: true,
    async run({ say, tap, type, wait }) {
      // the settings are open on the first visit
      await say('第一次使用，先設定計分條')
      await wait(500)
      await say('輸入隊名，也可以換顏色')
      await tap('.gc-set-team.away input'); await type('藍隊', 200); await wait(300)
      await tap('.gc-set-team.home input'); await type('紅隊', 200); await wait(800)
      await tap('.gc-set-back'); await wait(1000)
      await say('按紅色鍵開始錄影')
      await tap('.gc-rec'); await wait(1900)
      await say('進球時，按 +1、+2、+3 加分')
      await tap('.gc-pad-team.away button >> nth=1'); await wait(900)
      await tap('.gc-pad-team.home button >> nth=2'); await wait(2300)
      await say('遇到好球，按「精華」標記')
      await tap('.gc-mark'); await wait(1500)
      await say('再按一次紅色鍵結束錄影')
      await tap('.gc-rec'); await wait(900)
      const sure = page().locator('.sheet-backdrop .btn-primary, .sheet-backdrop .btn-danger')
      if (!(await page().locator('.gc-review').count()) && (await sure.count())) await tap(sure.last())
      await page().locator('.gc-review').waitFor({ timeout: 8000 })
      await wait(900)
      await say('在這裡儲存影片、查看精華')
      await wait(2600)
    },
  },
  teams: {
    route: '/teams',
    lightPage: true,
    db: (me) => ({ games: [game('g-soon', '下班打球團', 'kai', 'demo-a', 2 * HOUR, { playerIds: ['kai', me.id, 'jay', 'jun', 'yu', 'max'] })] }),
    async run({ say, tap, type, wait, btn }) {
      await say('先打開「球局名單」')
      await tap('.ts-roster-pill >> nth=0'); await wait(1000)
      await say('輸入名字，用逗號分隔多人')
      await tap('.ts-add input'); await type('小林，Leo，阿德，小陳', 130); await wait(500)
      await tap('.ts-add-btn'); await wait(1200)
      await say('也可以匯入球局的球友')
      await tap('.ts-import'); await wait(1100)
      await tap('.ts-game'); await wait(1500)
      await tap(btn('完成')); await wait(700)
      await say('按「隨機分隊」')
      await tap('.ts-split-pill'); await wait(2200)
      await say('點球員，可以換到另一隊')
      await tap('.ts-member >> nth=1'); await wait(1600)
      await say('按「複製」，貼到群組分享')
      await tap('.ts-copy'); await wait(1900)
    },
  },
  card: {
    route: '/card',
    ready: '.hc-keep:not([disabled])',
    lightPage: true,
    async run({ say, tap, wait, btn, fill }) {
      await say('按「編輯卡片」')
      await tap(btn('編輯卡片')); await wait(1200)
      await say('選擇喜歡的模板')
      await tap('.hc-template >> nth=1'); await wait(1300)
      await say('在「設計」換照片與隊色')
      await tap(btn('設計', 'tab')); await wait(1200)
      await tap('.hc-preset >> nth=2'); await wait(1300)
      await say('填寫名字、背號與球隊')
      await tap(btn('球員資料', 'tab')); await wait(700)
      await fill('#hc-pane-info input >> nth=0', 'Joji Hooper'); await wait(400)
      await fill('#hc-pane-info input >> nth=1', '7'); await wait(800)
      await tap(btn('完成')); await wait(1300)
      await say('點卡片可以翻面')
      await tap('.hc-flip'); await wait(1900)
      await say('完成後存到球員卡收藏')
      await tap('.hc-keep'); await wait(3000)
    },
  },
  friends: {
    route: '/me',
    db: (me) => ({ friendships: [...friends(me.id, 'kai', 'jay'), { key: ['jun', me.id].sort().join('|'), from: 'jun', to: me.id, status: 'pending', at: now() - HOUR }] }),
    async run({ say, tap, point, wait, btn, go, type }) {
      await say('點 QR code，讓球友掃描')
      await tap('.me-qr'); await wait(1600)
      await say('點右上角，掃描對方的條碼')
      await point('.qr-big-scan'); await wait(1300)
      await tap(btn('關閉')); await wait(500)
      await say('在好友頁接受邀請')
      await go('/me/friends'); await wait(1700)
      await tap(btn('接受')); await wait(1500)
      await say('也可以搜尋名稱或帳號')
      await tap('.glass-search input'); await type('小宇', 220); await wait(1700)
      await tap('.person-main >> nth=-1'); await wait(1900)
      await say('按「加入好友」送出邀請')
      await tap('.up-btn >> nth=0'); await wait(2000)
    },
  },
  chat: {
    route: '/chats',
    db: (me) => {
      const threadKey = ['kai', me.id].sort().join('|')
      const m = (id, fromId, text, ago) => ({ id, threadKey, fromId, kind: 'text', text, at: now() - ago })
      return {
        friendships: friends(me.id, 'kai', 'jay'),
        messages: [m('m1', me.id, '明天的球局還有位子嗎？', 2 * HOUR), m('m2', 'kai', '還有兩個名額！', 1.9 * HOUR), m('m3', 'kai', '記得帶深色球衣', 1.8 * HOUR)],
      }
    },
    async run({ say, tap, hold, type, wait, item }) {
      await say('點對話，進入聊天室')
      await tap(page().getByText('阿凱').first()); await wait(1700)
      await say('輸入訊息後送出')
      await tap('.cv-input input'); await type('收到，明天見！', 130); await wait(300)
      await tap('.cv-send'); await wait(1500)
      await say('長按訊息，開啟更多選項')
      await hold('[data-mid="m3"] .cv-bubble'); await wait(1600)
      await say('可以回覆、轉傳或拷貝')
      await tap(item('回覆')); await wait(1000)
      await type('好，我會帶', 150); await tap('.cv-send'); await wait(1500)
      await say('自己的訊息可以收回')
      await hold('.cv-press:last-of-type .cv-bubble >> nth=-1'); await wait(2300)
    },
  },
  courts: {
    route: '/me/courts',
    db: () => ({ favoriteCourts: [{ courtId: 'demo-a', isDefault: true, createdAt: 1 }] }),
    async run({ say, tap, type, wait, btn }) {
      await say('按右上角「＋」新增球場')
      await tap('[aria-label="新增球場"]'); await wait(1000)
      await say('搜尋球場名稱後點選')
      await tap('.fc-search input'); await type('青年', 220); await wait(1100)
      await tap('.fc-pick-list .sheet-option >> nth=0'); await wait(2000)
      await say('點「⋯」，可以設為主場')
      await tap('[aria-label="青年公園籃球場 的選項"]'); await wait(1100)
      await tap(btn('設為常去球場（主場）')); await wait(1800)
      await say('切換地圖，查看收藏位置')
      await tap('.fc-switch-float [aria-label="地圖"]'); await wait(2800)
      await say('建立球局時可以直接選用')
      await wait(1000)
    },
  },
  events: {
    route: '/events/new',
    async run({ say, tap, fill, wait, sheetBtn, poster }) {
      const next = 'button.pill-btn[type=submit]'
      await say('上傳比賽主視覺')
      await poster('.evs-body input[type=file]', '.evs-upload'); await wait(1600)
      await say('填寫標題與標語')
      await fill('.evs-input >> nth=0', '城市三對三挑戰賽')
      await fill('.evs-input >> nth=1', 'City 3x3')
      await wait(700); await tap(next); await wait(1100)
      await say('填寫連結與聯絡方式')
      await fill('.evs-input >> nth=0', 'https://example.com')
      await fill('.evs-input >> nth=1', '示範籃球協會')
      await fill('.evs-input >> nth=2', 'demo@example.com')
      await wait(500); await tap(next); await wait(1200)
      await say('確認內容後送出審核')
      await tap(next); await wait(1300)
      await tap('.evs-check'); await wait(500)
      await tap(sheetBtn('同意並送出')); await wait(5000)
      await say('審核結果會出現在通知')
      await wait(1500)
    },
  },
}

let current = null
/** the page being recorded, for steps that need more than the helpers */
const page = () => current
export const setPage = (p) => (current = p)
