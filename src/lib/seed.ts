import type { Court, DB, Game, User } from '../types'
import { dayOffset } from './utils'

export const DB_VERSION = 2

/** Account used by the「以示範帳號體驗」button on the login screen. */
export const DEMO_USER_ID = 'u-demo'

const courts: Court[] = [
  { id: 'c-daan', name: '大安運動中心', address: '台北市大安區辛亥路三段55號', lat: 25.0207, lng: 121.5456, indoor: true, hue: 18 },
  { id: 'c-xinyi', name: '信義運動中心', address: '台北市信義區松勤街100號', lat: 25.0313, lng: 121.565, indoor: true, hue: 210 },
  { id: 'c-nangang', name: '南港運動中心', address: '台北市南港區玉成街69號', lat: 25.0469, lng: 121.5847, indoor: true, hue: 260 },
  { id: 'c-wenshan', name: '文山運動中心', address: '台北市文山區興隆路三段222號', lat: 24.9993, lng: 121.5576, indoor: true, hue: 160 },
  { id: 'c-zhongshan', name: '中山運動中心', address: '台北市中山區中山北路二段44巷2號', lat: 25.0548, lng: 121.5226, indoor: true, hue: 40 },
  { id: 'c-songshan', name: '松山運動中心', address: '台北市松山區敦化北路1號', lat: 25.0486, lng: 121.55, indoor: true, hue: 330 },
  { id: 'c-ntu', name: '台大綜合體育館', address: '台北市大安區羅斯福路四段1號', lat: 25.0213, lng: 121.5354, indoor: true, hue: 0 },
  { id: 'c-xinsheng', name: '新生公園籃球場', address: '台北市中山區新生北路三段', lat: 25.07, lng: 121.5303, indoor: false, hue: 100 },
  { id: 'c-youth', name: '青年公園籃球場', address: '台北市萬華區水源路199號', lat: 25.0228, lng: 121.505, indoor: false, hue: 190 },
  { id: 'c-dajia', name: '大佳河濱公園籃球場', address: '台北市中山區濱江街5號', lat: 25.0756, lng: 121.539, indoor: false, hue: 140 },
]

function user(
  id: string,
  handle: string,
  displayName: string,
  extra: Partial<User>,
): User {
  return {
    id,
    handle,
    displayName,
    provider: 'demo',
    providerId: id,
    profileComplete: true,
    gender: 'male',
    height: 178,
    weight: 72,
    positions: ['G'],
    intensity: 'mid',
    showBasicInfo: true,
    avatarHue: 20,
    createdAt: Date.now() - 1000 * 60 * 60 * 24 * 90,
    ...extra,
  }
}

const users: User[] = [
  user('u-demo', 'demo', '示範球員', { height: 185, weight: 73, positions: ['F', 'C'], intensity: 'high', avatarHue: 24 }),
  user('u-marco', 'marco_hoops', '歐馬可', { height: 175, weight: 66, positions: ['G', 'F'], intensity: 'high', avatarHue: 330 }),
  user('u-shay', 'shay.court', '謝伊', { height: 168, weight: 60, positions: ['G'], intensity: 'mid', gender: 'female', avatarHue: 200 }),
  user('u-meiji', 'meiji_09', 'Meiji', { height: 182, weight: 80, positions: ['F'], intensity: 'mid', avatarHue: 0 }),
  user('u-jim', 'jim.bucket', 'Jim', { height: 190, weight: 88, positions: ['C'], intensity: 'high', avatarHue: 45, showBasicInfo: false }),
  user('u-jie', 'ajie_tw', '阿傑', { height: 173, weight: 70, positions: ['G'], intensity: 'low', avatarHue: 140 }),
  user('u-tiger', 'littletiger', '小虎', { height: 180, weight: 76, positions: ['F'], intensity: 'mid', avatarHue: 90 }),
  user('u-kelly', 'kelly_hoop', 'Kelly', { height: 165, weight: 55, positions: ['G'], intensity: 'low', gender: 'female', avatarHue: 280 }),
]

function game(g: Omit<Game, 'createdAt'>): Game {
  return { ...g, createdAt: Date.now() - 1000 * 60 * 60 * 24 }
}

const RULES_5V5 = '• 15 分鐘或 21 分先到，贏球留場\n• 犯規自己喊，不要硬吵\n• 請穿室內球鞋\n• 歡迎各位置，缺中鋒'

const games: Game[] = [
  game({ id: 'g-1', title: '信義 5 v 5 室內場', hostId: 'u-marco', courtId: 'c-xinyi', date: dayOffset(1), startTime: '20:00', endTime: '22:00', intensity: 'high', capacity: 10, fee: 250, notes: RULES_5V5, playerIds: ['u-marco', 'u-meiji', 'u-jim', 'u-tiger'] }),
  game({ id: 'g-2', title: '週末晚上爽爽局 5 v 5', hostId: 'u-demo', courtId: 'c-daan', date: dayOffset(3), startTime: '20:00', endTime: '22:30', intensity: 'high', capacity: 10, fee: 200, notes: '• 20 分鐘或 15 分，連勝最多兩場\n• 請準時到，遲到先排隊\n• 禮貌打球', playerIds: ['u-demo', 'u-marco', 'u-shay'] }),
  game({ id: 'g-3', title: '台大下課隨便打 3 v 3', hostId: 'u-jie', courtId: 'c-ntu', date: dayOffset(0), startTime: '18:30', endTime: '20:30', intensity: 'low', capacity: 6, fee: 0, notes: '• 半場 3 v 3，11 分\n• 新手非常歡迎，純流汗', playerIds: ['u-jie', 'u-kelly'] }),
  game({ id: 'g-4', title: '新生公園早晨鬥牛', hostId: 'u-tiger', courtId: 'c-xinsheng', date: dayOffset(2), startTime: '07:00', endTime: '09:00', intensity: 'mid', capacity: 8, fee: 0, notes: '• 戶外場，下雨取消（前一晚會在聊天室通知）', playerIds: ['u-tiger', 'u-meiji', 'u-jie'] }),
  game({ id: 'g-5', title: '南港下班局', hostId: 'u-shay', courtId: 'c-nangang', date: dayOffset(4), startTime: '19:30', endTime: '21:30', intensity: 'mid', capacity: 10, fee: 150, notes: '• 場地費平分\n• 女生、新手都歡迎', playerIds: ['u-shay', 'u-kelly', 'u-jie', 'u-tiger', 'u-marco'] }),
  game({ id: 'g-6', title: '文山週日全場', hostId: 'u-jim', courtId: 'c-wenshan', date: dayOffset(5), startTime: '14:00', endTime: '17:00', intensity: 'high', capacity: 10, fee: 220, notes: '• 強度偏高，有對抗\n• 球隊分邊會依位置平均分配', playerIds: ['u-jim', 'u-marco', 'u-meiji', 'u-tiger', 'u-jie', 'u-shay', 'u-kelly', 'u-demo'] }),
  game({ id: 'g-7', title: '河濱夕陽 3 v 3', hostId: 'u-kelly', courtId: 'c-dajia', date: dayOffset(6), startTime: '16:30', endTime: '18:30', intensity: 'low', capacity: 6, fee: 0, notes: '• 輕鬆打，打完一起吃晚餐', playerIds: ['u-kelly'] }),
  // past games for the record page
  game({ id: 'g-p1', title: '0901 臺大新體', hostId: 'u-marco', courtId: 'c-ntu', date: dayOffset(-20), startTime: '20:00', endTime: '22:00', intensity: 'high', capacity: 10, fee: 100, notes: '', playerIds: ['u-marco', 'u-demo', 'u-jim', 'u-meiji'] }),
  game({ id: 'g-p2', title: '文山室內場 5 v 5', hostId: 'u-jim', courtId: 'c-wenshan', date: dayOffset(-12), startTime: '19:00', endTime: '21:30', intensity: 'mid', capacity: 10, fee: 200, notes: '', playerIds: ['u-jim', 'u-demo', 'u-tiger'] }),
  game({ id: 'g-p3', title: '南港室內 5 v 5', hostId: 'u-shay', courtId: 'c-nangang', date: dayOffset(-5), startTime: '20:00', endTime: '22:00', intensity: 'mid', capacity: 10, fee: 150, notes: '', playerIds: ['u-shay', 'u-demo', 'u-marco'] }),
]

export function createSeed(): DB {
  return {
    version: DB_VERSION,
    users,
    courts,
    games,
    friendships: [
      { key: 'u-demo|u-shay', from: 'u-shay', to: 'u-demo', status: 'accepted' },
      { key: 'u-demo|u-meiji', from: 'u-demo', to: 'u-meiji', status: 'accepted' },
      { key: 'u-demo|u-jim', from: 'u-jim', to: 'u-demo', status: 'accepted' },
      { key: 'u-demo|u-tiger', from: 'u-demo', to: 'u-tiger', status: 'accepted' },
      { key: 'u-demo|u-kelly', from: 'u-kelly', to: 'u-demo', status: 'pending' },
    ],
    messages: [],
    results: [
      { userId: 'u-demo', gameId: 'g-p1', result: 'win' },
      { userId: 'u-demo', gameId: 'g-p2', result: 'win' },
      { userId: 'u-marco', gameId: 'g-p1', result: 'loss' },
      { userId: 'u-marco', gameId: 'g-p3', result: 'win' },
    ],
  }
}
