import media from './guides.json'

/**
 * 使用說明: one short video per feature, in the order they are shown. The videos are recorded by
 * scripts/guide/record.mjs and uploaded to Vercel Blob by scripts/guide/publish.mjs, which writes their
 * addresses to guides.json: they stay out of the app itself, so one can be replaced without a big download.
 */
export interface Guide {
  id: string
  title: string
  /** one line under the video: what the video itself can't show */
  note: string
  /** the feature's page */
  to: string
  video: string
  poster: string
}

const LIST: Omit<Guide, 'video' | 'poster'>[] = [
  { id: 'find-game', title: '找球局', note: '在球局地圖尋找附近的球局並報名。', to: '/explore' },
  { id: 'create-game', title: '建立球局', note: '發起自己的球局，邀請球友加入。', to: '/create' },
  { id: 'records', title: '戰績回報', note: '查看開打倒數，並在賽後回報勝敗。', to: '/me/records' },
  { id: 'friends', title: '好友', note: '用 QR code 或搜尋，加入其他球友。', to: '/me/friends' },
  { id: 'chat', title: '聊天室', note: '與球友聯絡，長按訊息有更多功能。', to: '/chats' },
  { id: 'courts', title: '收藏球場', note: '收藏常去的球場，並設定主場。', to: '/me/courts' },
  { id: 'scoreboard', title: '計分版', note: '記錄比分、比賽時間與進攻時間。', to: '/scoreboard' },
  { id: 'teams', title: '分隊器', note: '輸入或匯入名單，隨機分成 2 至 8 隊。', to: '/teams' },
  { id: 'clipboard', title: '戰術版', note: '擺放球員、畫出跑位並錄成影片。', to: '/clipboard' },
  { id: 'stats', title: '紀錄台', note: '記錄每位球員的數據，賽後匯出 PDF。', to: '/stats' },
  { id: 'gamecam', title: '賽事錄影', note: '錄影時同步顯示計分條，並標記精華。', to: '/gamecam' },
  { id: 'card', title: '球員卡', note: '製作專屬球員卡，收藏或分享給球友。', to: '/card' },
  { id: 'events', title: '刊登賽事', note: '提交賽事資料，審核後刊登於首頁。', to: '/events/new' },
]

/** Only those whose video is up. */
export const GUIDES: Guide[] = LIST.flatMap((g) => {
  const m = (media as Record<string, { video: string; poster: string } | undefined>)[g.id]
  return m ? [{ ...g, ...m }] : []
})

const SEEN_KEY = 'hooperally.guide-hint'

/** Whether this device has been told about 使用說明 (asked once, whatever the answer). */
export function guideHintSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) !== null
  } catch {
    return true // nowhere to remember it: don't ask on every visit
  }
}
export function markGuideHintSeen() {
  try {
    localStorage.setItem(SEEN_KEY, String(Date.now()))
  } catch {
    /* guideHintSeen says yes then */
  }
}
