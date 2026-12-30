import type { SVGProps } from 'react'
import scoreboardSvg from '../assets/icons/scoreboard.svg?raw'
import tacticsSvg from '../assets/icons/tactics.svg?raw'
import trashSvg from '../assets/icons/trash.svg?raw'
import personSvg from '../assets/icons/person.svg?raw'
import bill100Svg from '../assets/icons/bill-100.svg?raw'
import courtPng from '../assets/icons/court.png'
import gearSvg from '../assets/icons/gear.svg?raw'
import inviteSvg from '../assets/icons/invite.svg?raw'
import cameraSvg from '../assets/icons/camera.svg?raw'
import pinSvg from '../assets/icons/pin.svg?raw'
import playlistSvg from '../assets/icons/playlist.svg?raw'
import shoeSvg from '../assets/icons/shoe.svg?raw'
import checkSvg from '../assets/icons/check.svg?raw'
import notificationsSvg from '../assets/icons/notifications.svg?raw'
import billboardSvg from '../assets/icons/billboard.svg?raw'
import blockSvg from '../assets/icons/block.svg?raw'
import termsSvg from '../assets/icons/terms of service.svg?raw'
import privacySvg from '../assets/icons/privacy.svg?raw'
import contactDevSvg from '../assets/icons/contact developer.svg?raw'
import backEndSvg from '../assets/icons/back-end.svg?raw'
import versionSvg from '../assets/icons/version.svg?raw'
import aboutDevSvg from '../assets/icons/about developer.svg?raw'

type P = SVGProps<SVGSVGElement>
const base = (p: P) => ({
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  ...p,
})

export const IconHome = (p: P) => (
  <svg {...base(p)}><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /></svg>
)
export const IconBall = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3v18M5.6 5.6c3.5 3.2 3.5 9.6 0 12.8M18.4 5.6c-3.5 3.2-3.5 9.6 0 12.8" /></svg>
)
export const IconUser = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>
)
export const IconBack = (p: P) => (
  <svg {...base(p)}><path d="M15 5 8 12l7 7" /></svg>
)
export const IconPin = (p: P) => (
  <svg {...base(p)}><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
)
export const IconCalendar = (p: P) => (
  <svg {...base(p)}><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
)
export const IconClock = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
)
export const IconGear = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
)
export const IconSend = (p: P) => (
  <svg {...base(p)}><path d="M21 3 10 14M21 3l-7 18-4-7-7-4z" /></svg>
)
export const IconSearch = (p: P) => (
  <svg {...base(p)}><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
)
export const IconPlus = (p: P) => (
  <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>
)
/** iOS's Share button: a box with an arrow out of the top. */
export const IconShareIOS = (p: P) => (
  <svg {...base(p)}><path d="M12 3v12M8 7l4-4 4 4" /><path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" /></svg>
)
export const IconPlusSquare = (p: P) => (
  <svg {...base(p)}><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M12 8.5v7M8.5 12h7" /></svg>
)
export const IconClose = (p: P) => (
  <svg {...base(p)}><path d="M6 6l12 12M18 6 6 18" /></svg>
)
/** Flag on a pole: 檢舉. */
export const IconFlag = (p: P) => (
  <svg {...base(p)}><path d="M5.5 21V4M5.5 4.5h11l-2.5 4 2.5 4h-11" /></svg>
)
export const IconMore = (p: P) => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p}><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
)
export const IconCheck = (p: P) => (
  <svg {...base(p)}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
)
export const IconUserPlus = (p: P) => (
  <svg {...base(p)}><circle cx="9" cy="8" r="4" /><path d="M2 21c0-4 3-6.5 7-6.5s7 2.5 7 6.5M19 8v6M16 11h6" /></svg>
)
export const IconLock = (p: P) => (
  <svg {...base(p)}><rect x="4.5" y="10.5" width="15" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></svg>
)
/** Menu: two long lines and a short one under them, flush right. */
export const IconMenu = (p: P) => (
  <svg {...base(p)} strokeWidth={2}><path d="M3 6h18M3 12h18M11 18h10" /></svg>
)
export const IconLocate = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2.5" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
)
export const IconEdit = (p: P) => (
  <svg {...base(p)}><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></svg>
)

/* ---------- redesign (filled / illustrative) ---------- */

const solid = (p: P) => ({ width: 24, height: 24, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true, ...p })

export const IconHomeSolid = (p: P) => (
  <svg {...solid(p)}><path d="M12 2.6 2.3 10.4a1.2 1.2 0 0 0 .7 2.1h1.3v7.8c0 .8.6 1.4 1.4 1.4h3.8v-5.6a2.5 2.5 0 0 1 5 0v5.6h3.8c.8 0 1.4-.6 1.4-1.4v-7.8H21a1.2 1.2 0 0 0 .7-2.1z" /></svg>
)
export const IconMapSolid = (p: P) => (
  <svg {...solid(p)}><path d="M2.5 5.6c0-.5.3-.9.8-1.1L8.2 3v17l-4.6 1.4a.9.9 0 0 1-1.1-.9zM9.8 3l4.4 1.7v17L9.8 20zM15.8 4.6 20.4 3a.9.9 0 0 1 1.1.9v14.5c0 .5-.3.9-.8 1.1l-4.9 1.6z" /></svg>
)
export const IconBallPlus = (p: P) => (
  <svg width={28} height={24} viewBox="0 0 28 24" aria-hidden {...p}>
    <circle cx="11" cy="11" r="10" fill="currentColor" />
    <path d="M1 11h20M11 1v20M4 4c3.6 3.6 3.6 10.4 0 14M18 4c-3.6 3.6-3.6 10.4 0 14" stroke="var(--icon-cut, #641919)" strokeWidth="1.5" fill="none" />
    <path d="M23.5 16v7M20 19.5h7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
)
/** Notifications (訊息通知). */
export const IconBell = (p: P) => (
  <svg width={34} height={38} viewBox="0 0 34 38" aria-hidden {...p}>
    <path d="M17 3a11 11 0 0 0-11 11v8.5L3 28v1.5h28V28l-3-5.5V14A11 11 0 0 0 17 3Z" fill="currentColor" />
    <path d="M12.5 32.5a4.5 4.5 0 0 0 9 0Z" fill="currentColor" />
  </svg>
)

/** 聯繫開發者: a speech bubble with a pencil line. */
export const IconFeedback = (p: P) => (
  <svg width={38} height={36} viewBox="0 0 38 36" aria-hidden {...p}>
    <path d="M7 3h24a5 5 0 0 1 5 5v14a5 5 0 0 1-5 5H17l-8 7v-7H7a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5Z" fill="currentColor" />
    <path d="M10.5 12.5h17M10.5 18h11" stroke="var(--icon-cut, #1c1c1c)" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
)

/** 刊登賽事: a cup */
export const IconTrophy = (p: P) => (
  <svg width={36} height={36} viewBox="0 0 36 36" aria-hidden {...p}>
    <path d="M8 4h20v9a10 10 0 0 1-20 0V4Z" fill="currentColor" />
    <path d="M8 7H4.5v3.5A6 6 0 0 0 9 16.3M28 7h3.5v3.5a6 6 0 0 1-4.5 5.8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
    <path d="M15.5 22.5h5l1 5h-7l1-5Z" fill="currentColor" />
    <rect x="10" y="28" width="16" height="5" rx="1.5" fill="currentColor" />
    <path d="M14 9.5v4" stroke="var(--icon-cut, #1c1c1c)" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
)

export const IconWalkie = (p: P) => (
  <svg width={26} height={40} viewBox="0 0 26 40" aria-hidden {...p}>
    <path d="M6 2v10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    <rect x="2" y="10" width="22" height="28" rx="7" fill="currentColor" />
    <path d="M8 18.5h10M8 23h10" stroke="var(--icon-cut, #641919)" strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="13" cy="31" r="1.8" fill="var(--icon-cut, #641919)" />
  </svg>
)
export const IconRecord = (p: P) => (
  <svg width={52} height={40} viewBox="0 0 52 40" aria-hidden {...p}>
    <path d="M3 9h30M3 20h30M3 31h30" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
    <g fontSize="5.4" fontWeight="700" textAnchor="middle" fill="#fff" fontFamily="system-ui, sans-serif">
      <circle cx="43" cy="5" r="4.4" fill="#2f9e4f" /><text x="43" y="7">W</text>
      <circle cx="43" cy="20" r="4.4" fill="#d9413a" /><text x="43" y="22">L</text>
      <circle cx="43" cy="35" r="4.4" fill="#2f9e4f" /><text x="43" y="37">W</text>
    </g>
  </svg>
)
/** 賽事錄影: a movie camera */
export const IconVideoCam = (p: P) => (
  <svg width={46} height={36} viewBox="0 0 46 36" aria-hidden {...p}>
    <circle cx="10" cy="8" r="7" fill="currentColor" />
    <circle cx="25" cy="8" r="7" fill="currentColor" />
    <circle cx="10" cy="8" r="2.6" fill="#161616" />
    <circle cx="25" cy="8" r="2.6" fill="#161616" />
    <rect x="1" y="14" width="32" height="21" rx="3" fill="currentColor" />
    <path d="M35 20.5 45 14.5v20l-10-6z" fill="currentColor" />
  </svg>
)
/** 分隊器: a blue side and a red side */
export const IconTeamSplit = (p: P) => (
  <svg width={44} height={40} viewBox="0 0 44 40" aria-hidden {...p}>
    <rect x="1" y="7" width="15" height="31" rx="3" fill="#2b6ae6" />
    <rect x="28" y="7" width="15" height="31" rx="3" fill="#d9413a" />
    <rect x="20.6" y="0" width="2.8" height="40" rx="1.4" fill="currentColor" />
  </svg>
)
/** 球員卡生成器: an ID card with a portrait */
export const IconPlayerCard = (p: P) => (
  <svg width={34} height={46} viewBox="0 0 34 46" aria-hidden {...p}>
    <rect x="1.5" y="1.5" width="31" height="43" rx="3" fill="none" stroke="currentColor" strokeWidth="2.6" />
    <rect x="6" y="6" width="22" height="18" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" />
    <circle cx="17" cy="13" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
    <path d="M10.5 23.5c.8-4 3.4-6 6.5-6s5.7 2 6.5 6" fill="none" stroke="currentColor" strokeWidth="1.8" />
    <path d="M6 29h22M6 32.5h22M6 36h22M6 39.5h22" stroke="currentColor" strokeWidth="1.4" />
  </svg>
)
/** 紀錄台: a bar chart in a frame */
export const IconStats = (p: P) => (
  <svg width={40} height={40} viewBox="0 0 40 40" aria-hidden {...p}>
    <rect x="1.5" y="1.5" width="37" height="37" rx="2" fill="none" stroke="currentColor" strokeWidth="2.4" />
    <path d="M11 30V13M20 30V20M29 30V17" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
)
export const IconBill = ({ value, ...p }: P & { value: number }) => (
  <svg width={46} height={28} viewBox="0 0 46 28" aria-hidden {...p}>
    <rect x="1.5" y="1.5" width="43" height="25" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
    <rect x="5" y="5" width="36" height="18" rx="9" fill="currentColor" />
    <text x="23" y="18.6" textAnchor="middle" fontSize="12" fontWeight="800" fill="#161616" fontFamily="system-ui, sans-serif">{value}</text>
  </svg>
)
export const IconCoin = ({ value, ...p }: P & { value: number }) => (
  <svg width={28} height={28} viewBox="0 0 28 28" aria-hidden {...p}>
    <circle cx="14" cy="14" r="12" fill="none" stroke="currentColor" strokeWidth="2.2" />
    <circle cx="14" cy="14" r="8.6" fill="currentColor" />
    <text x="14" y="18" textAnchor="middle" fontSize="10" fontWeight="800" fill="#161616" fontFamily="system-ui, sans-serif">{value}</text>
  </svg>
)
/** Location pin: the Figma file (src/assets/icons/pin.svg), used wherever a place is shown. */
export const IconPinSolid = ({ width = 10, height = 16 }: { width?: number; height?: number }) => <SvgFile svg={PIN} width={width} height={height} />
export const IconArrowUpRight = (p: P) => (
  <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden {...p}>
    <path d="M4 12 12 4M5.5 4H12v6.5" />
  </svg>
)
export const IconExpand = (p: P) => (
  <svg width={22} height={22} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="square" aria-hidden {...p}>
    <path d="M13 3h6v6M3 13v6h6" />
  </svg>
)
export const IconCollapse = (p: P) => (
  <svg width={22} height={22} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="square" aria-hidden {...p}>
    <path d="M19 9h-6V3M9 19v-6H3" />
  </svg>
)
export const IconStepArrow = ({ down, ...p }: P & { down?: boolean }) => (
  <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden {...p}>
    <circle cx="10" cy="10" r="10" fill="currentColor" />
    <path d={down ? 'M10 5v10M6 11l4 4 4-4' : 'M10 15V5M6 9l4-4 4 4'} fill="none" stroke="#161616" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)
export const IconListSolid = (p: P) => (
  <svg {...solid(p)}>
    <circle cx="4" cy="6" r="1.8" /><circle cx="4" cy="12" r="1.8" /><circle cx="4" cy="18" r="1.8" />
    <rect x="8" y="4.8" width="14" height="2.4" rx="1.2" /><rect x="8" y="10.8" width="14" height="2.4" rx="1.2" /><rect x="8" y="16.8" width="14" height="2.4" rx="1.2" />
  </svg>
)
/** The four-colour map pin: "open in Google Maps". */
export const IconMapsPin = (p: P) => (
  <svg width={18} height={26} viewBox="0 0 18 26" aria-hidden {...p}>
    <path d="M9 0a9 9 0 0 0-6.9 14.8L9 7.6V0z" fill="#4285F4" />
    <path d="M9 0v7.6l6.9 7.2A9 9 0 0 0 9 0z" fill="#EA4335" />
    <path d="M2.1 14.8C4.6 17.9 7.6 20.6 9 26V7.6z" fill="#34A853" />
    <path d="M15.9 14.8 9 7.6V26c1.4-5.4 4.4-8.1 6.9-11.2z" fill="#FBBC04" />
    <circle cx="9" cy="9" r="3.3" fill="#fff" />
  </svg>
)
export const IconMusic = (p: P) => (
  <svg {...base(p)}><path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></svg>
)

/* ---------- icons from Figma (src/assets/icons) ----------
   Drawn white in Figma; recoloured to currentColor so CSS sets the colour. Replace a file to update it. */


const recolor = (svg: string) => svg.replace(/fill="white"/g, 'fill="currentColor"').replace(/\sfill-opacity="[^"]*"/g, '')

function SvgFile({ svg, className = '', width, height }: { svg: string; className?: string; width?: number; height?: number }) {
  return <span className={'svg-file ' + className} style={{ width, height }} aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />
}

const SCOREBOARD = recolor(scoreboardSvg)
const TACTICS = recolor(tacticsSvg)
const PERSON = recolor(personSvg)
const BILL_100 = recolor(bill100Svg)
const GEAR = recolor(gearSvg)
const INVITE = recolor(inviteSvg)
// drawn in #151515; paint it with the text color instead
const CAMERA = cameraSvg.replace(/fill="#151515"/g, 'fill="currentColor"')
const PIN = recolor(pinSvg)
const PLAYLIST = recolor(playlistSvg)
const SHOE = recolor(shoeSvg)
// drawn as a white stroke
const CHECK = checkSvg.replace(/stroke="white"/g, 'stroke="currentColor"')
// drawn as a white stroke: a rounded square with a dot at its open corner
const NOTIFICATIONS = notificationsSvg.replace(/stroke="white"/g, 'stroke="currentColor"')
// 設定與動態: drawn white (filled or stroked); 封鎖 is drawn black
const restroke = (svg: string) => recolor(svg).replace(/stroke="white"/g, 'stroke="currentColor"')
const BILLBOARD = restroke(billboardSvg)
const BLOCK = blockSvg.replace(/fill="black"/g, 'fill="currentColor"')
const TERMS = restroke(termsSvg)
const PRIVACY = restroke(privacySvg)
const CONTACT_DEV = restroke(contactDevSvg)
const BACK_END = restroke(backEndSvg)
const VERSION = restroke(versionSvg)
const ABOUT_DEV = restroke(aboutDevSvg)

export const FigmaScoreboard = (p: { width?: number; height?: number }) => <SvgFile svg={SCOREBOARD} {...p} />
export const FigmaTactics = (p: { width?: number; height?: number }) => <SvgFile svg={TACTICS} {...p} />
export const FigmaPerson = (p: { width?: number; height?: number }) => <SvgFile svg={PERSON} {...p} />
export const FigmaBill100 = (p: { width?: number; height?: number }) => <SvgFile svg={BILL_100} {...p} />
export const FigmaCamera = ({ width = 18, height = 16 }: { width?: number; height?: number }) => <SvgFile svg={CAMERA} width={width} height={height} />
export const FigmaGear = ({ width = 24, height = 24 }: { width?: number; height?: number }) => <SvgFile svg={GEAR} width={width} height={height} />
/** 邀請打球: two players and a plus. */
export const FigmaInvite = ({ width = 38, height = 22 }: { width?: number; height?: number }) => <SvgFile svg={INVITE} width={width} height={height} />
export const FigmaPlaylist = ({ width = 40, height = 40 }: { width?: number; height?: number }) => <SvgFile svg={PLAYLIST} width={width} height={height} />
export const FigmaCheck = ({ width = 18, height = 14 }: { width?: number; height?: number }) => <SvgFile svg={CHECK} width={width} height={height} />
/** 通知 */
export const FigmaNotifications = ({ width = 22, height = 22 }: { width?: number; height?: number }) => <SvgFile svg={NOTIFICATIONS} width={width} height={height} />
export const FigmaShoe = ({ width = 34, height = 34 }: { width?: number; height?: number }) => <SvgFile svg={SHOE} width={width} height={height} />
/** Court illustration (a picture, not a vector, in the Figma file). */
/** 刪除: the Figma trash can, drawn in its own red (#EA4335). */
/** `tint`: drawn in the text's color (currentColor) instead of the file's red, to match the words beside it. */
export const FigmaTrash = ({ width = 22, height = 26, tint }: { width?: number; height?: number; tint?: boolean }) => (
  <SvgFile svg={tint ? TRASH_TINT : trashSvg} width={width} height={height} />
)
const TRASH_TINT = trashSvg.replace(/fill="#EA4335"/gi, 'fill="currentColor"')
/* 設定與動態 (src/assets/icons): 刊登賽事, 已封鎖的用戶, 服務條款, 隱私權政策, 聯繫開發者, 管理後台 */
export const FigmaBillboard = ({ width = 22, height = 21 }: { width?: number; height?: number }) => <SvgFile svg={BILLBOARD} width={width} height={height} />
export const FigmaBlock = ({ width = 24, height = 23 }: { width?: number; height?: number }) => <SvgFile svg={BLOCK} width={width} height={height} />
export const FigmaTerms = ({ width = 26, height = 26 }: { width?: number; height?: number }) => <SvgFile svg={TERMS} width={width} height={height} />
export const FigmaPrivacy = ({ width = 21, height = 25 }: { width?: number; height?: number }) => <SvgFile svg={PRIVACY} width={width} height={height} />
export const FigmaContactDev = ({ width = 25, height = 25 }: { width?: number; height?: number }) => <SvgFile svg={CONTACT_DEV} width={width} height={height} />
export const FigmaBackEnd = ({ width = 26, height = 27 }: { width?: number; height?: number }) => <SvgFile svg={BACK_END} width={width} height={height} />
/* 版本資訊, 關於開發者 (src/assets/icons); 帳號綁定 is a stand-in until its file is there */
export const IconAccount = (p: P) => (
  <svg width={26} height={26} viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p}>
    <path fillRule="evenodd" d="M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21ZM12 5.5a3.6 3.6 0 1 1 0 7.2 3.6 3.6 0 0 1 0-7.2Zm0 15a8.4 8.4 0 0 1-6.3-2.85c.9-1.95 3.3-3.15 6.3-3.15s5.4 1.2 6.3 3.15A8.4 8.4 0 0 1 12 20.5Z" />
  </svg>
)
/** 使用說明: a play mark in a screen */
export const IconGuide = (p: P) => (
  <svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden {...p}>
    <rect x="5" y="1.8" width="14" height="20.4" rx="3.4" /><path d="m10 8.6 5 3.4-5 3.4z" fill="currentColor" strokeWidth="1.2" />
  </svg>
)
export const FigmaVersion = ({ width = 22, height = 25 }: { width?: number; height?: number }) => <SvgFile svg={VERSION} width={width} height={height} />
export const FigmaAboutDev = ({ width = 28, height = 27 }: { width?: number; height?: number }) => <SvgFile svg={ABOUT_DEV} width={width} height={height} />
export const FigmaCourt = ({ width = 60 }: { width?: number }) => <img className="svg-file" src={courtPng} width={width} alt="" />

/** Apple logo, for Sign in with Apple and the account badge. Takes the text colour. */
export const AppleLogo = ({ size = 20, ...p }: P & { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden {...p}>
    <path
      fill="currentColor"
      d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"
    />
  </svg>
)
