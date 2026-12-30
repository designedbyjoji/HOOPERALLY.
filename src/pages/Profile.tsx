import { ReportUserSheet } from '../components/ReportUser'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent, ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { PRESET_LOCATIONS, useFresh, useMe, useStore, useUser, useUserSearch } from '../lib/store'
import type { UserLocation } from '../lib/store'
import { friendsOf, friendStatus, incomingRequests, recruitingHostedBy, statsOf } from '../lib/selectors'
import { GENDER_LABEL, INTENSITY_EN, INTENSITY_LABEL } from '../lib/utils'
import { pushSupport } from '../lib/push'
import { isAdmin } from '../lib/admin'
import type { Gender, Intensity, Position, User } from '../types'
import lineLogo from '../assets/LINE.svg'
import adminLabel from '../assets/icons/admin-label.svg'
import { Avatar, Empty, PageHead, TopBar, useUI } from '../components/ui'
import { DistrictMenu } from '../components/DistrictMenu'
import { ShareProfileButton } from '../components/ShareProfile'
import { ProfileQr } from '../components/ProfileQr'
import { AvatarCropper } from '../components/AvatarCropper'
import { MyShelves, PlayerShelves, usePlayerShown } from '../components/ProfileShelves'
import { AppleLogo, FigmaBackEnd, FigmaBillboard, FigmaBlock, FigmaCamera, FigmaAboutDev, FigmaContactDev, FigmaCourt, FigmaGear, FigmaInvite, FigmaNotifications, FigmaPrivacy, FigmaTerms, FigmaVersion, IconAccount, IconBack, IconClose, IconGuide, IconMenu, IconMore, IconPinSolid, IconSearch, IconUserPlus, IconWalkie } from '../components/Icons'
import { AboutDevSheet, BlockedSheet, LiveActivitiesSheet } from '../components/SettingsSheets'
import { hasLiveActivities, setLiveAll, useLivePrefs } from '../lib/livePrefs'
import { isNative, SITE_ORIGIN } from '../lib/native'
import { currentPosition } from '../lib/geo'
import { PeopleSkeleton, ProfileSkeleton } from '../components/Loader'
import { hostRating, IconThumbUp, openAppReview } from '../components/RatingPrompts'

/* ---------- shared pieces ---------- */

/** 版本資訊 in 設定與動態: keep in step with MARKETING_VERSION in the iOS project. */
const APP_VERSION = '1.0'
/** 帳號綁定: the login the account belongs to. */
const PROVIDER_NAME: Record<User['provider'], string> = { google: 'Google', apple: 'Apple', line: 'LINE' }

const GENDER_EN: Record<Gender, string> = { male: 'Men', female: 'Women', other: 'Other' }

function Stat({ label, value, to }: { label: string; value: ReactNode; to?: string }) {
  return to ? (
    <Link to={to} className="me-stat"><span>{label}</span><b>{value}</b></Link>
  ) : (
    <div className="me-stat"><span>{label}</span><b>{value}</b></div>
  )
}

/**
 * The dark card: avatar, name, stats, and the white strip of basic info when 顯示在個人檔案 is on.
 * `draft`: a live preview of a profile still being filled in, so the strip always shows, with — for what's missing.
 * `qr`: the QR code of the profile link in the top-right corner.
 */
export function PlayerCard({ user, location, linkable = false, own = linkable, draft = false, qr = false }: {
  user: User
  location?: string
  linkable?: boolean
  own?: boolean
  draft?: boolean
  qr?: boolean
}) {
  const { db } = useStore()
  const stats = statsOf(db, user.id)
  const rating = hostRating(user)

  return (
    <section className="me-card" aria-label={own ? '我的資料' : `${user.displayName} 的資料`}>
      <div className="me-top">
        <Avatar user={user} size={96} />
        <div className="me-ident">
          <h2 className="me-name">
            <span className="ellipsis">{user.displayName}</span>
            {own && <ProviderMark provider={user.provider} />}
            {/* the owner's accounts, as others see them: unexplained on purpose, so no alt or title */}
            {!own && isAdmin(user.id) && <img className="me-admin" src={adminLabel} alt="" draggable={false} />}
          </h2>
          <span className="me-handle ellipsis">@{user.handle}</span>
          {location && <span className="me-loc"><IconPinSolid width={12} height={17} /> {location}</span>}
        </div>
        {qr && <ProfileQr user={user} />}
      </div>
      <div className={'me-stats' + (rating ? ' has-rating' : '')}>
        <Stat label="好友" value={stats.friends} to={linkable ? '/me/friends' : undefined} />
        <Stat label="總約局數" value={stats.games} to={linkable ? '/me/records' : undefined} />
        <Stat label="勝場/敗場" value={`${stats.wins}/${stats.losses}`} to={linkable ? '/me/records' : undefined} />
        {/* 球局評分: what players gave the games they hosted, once there are 3 */}
        {rating && <Stat label="球局評分" value={rating} />}
      </div>
      {(user.showBasicInfo || draft) && (
        <div className="me-strip">
          <span>{GENDER_EN[user.gender]}</span>
          <span>{user.height || '—'}cm, {user.weight || '—'}kg</span>
          <span>{user.positions.length ? user.positions.join(', ') : '—'}</span>
          <span className={'me-int-' + user.intensity}>{INTENSITY_EN[user.intensity]}</span>
        </div>
      )}
    </section>
  )
}

/* ---------- my profile ---------- */

export function MyProfile() {
  const { location } = useStore()
  const me = useMe()
  const [menu, setMenu] = useState(false)

  return (
    <div className="page pf-page">
      <PageHead
        lines={['HOOPER.', 'PROFILE.']}
        label="個人檔案"
        right={
          <button type="button" className="glass-circle menu-btn" onClick={() => setMenu(true)} aria-label="選單" aria-haspopup="dialog">
            <IconMenu width={24} height={24} />
          </button>
        }
      />

      <div className="me-layout pf-layout">
        <div className="me-side">
          <PlayerCard user={me} location={location.label} linkable qr />
          <div className="me-actions">
            <Link to="/me/edit" className="me-action"><FigmaGear width={20} height={20} /> 編輯 HOOPER 檔案</Link>
            <ShareProfileButton user={me} location={location.label} />
          </div>
        </div>
        <MyShelves />
      </div>

      {menu && <ProfileMenu onClose={() => setMenu(false)} />}
    </div>
  )
}

/**
 * The top-right 選單, as a sheet from the bottom: everything on the profile besides its three tabs
 * (收藏球場, 刊登賽事, 訊息通知, 聯繫開發者, 管理後台), then 登出 and 刪除帳號.
 */
function ProfileMenu({ onClose }: { onClose: () => void }) {
  const { db, logout, deleteAccount, addAccount } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const { confirm, toast } = useUI()
  const [deleting, setDeleting] = useState(false)
  /** 已封鎖的用戶, 動態島 or 關於開發者, open over 設定與動態 */
  const [sub, setSub] = useState<'blocked' | 'live' | 'about' | null>(null)
  const admin = isAdmin(me.id)

  useEffect(() => {
    // Escape closes what's on top first
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (sub ? setSub(null) : onClose())
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, sub])

  const onLogout = async () => {
    onClose()
    if (await confirm({ title: '確定要登出？', confirmText: '登出', danger: true })) {
      // other accounts signed in on this device (多帳號): the next one takes over
      const next = await logout()
      // another account took over: stay on 個人檔案, now showing that account
      if (next) toast(`已切換到 @${next.handle}`)
      else nav('/login', { replace: true })
    }
  }

  /** 刪除帳號: asked twice, since nothing comes back. Everything the account made goes with it. */
  const onDelete = async () => {
    onClose()
    const sure = await confirm({
      title: '刪除帳號？',
      message:
        '你的 HOOPER 檔案、照片、球鞋櫃、球員卡、歌單、好友與聊天訊息都會永久刪除。你開過的球局（包括已經打完的）也會一起刪除，參加過的球友將看不到這些球局與戰績；還沒開打的球局，已報名的球友會收到取消通知。',
      confirmText: '繼續',
      danger: true,
    })
    if (!sure) return
    const final = await confirm({ title: '確定永久刪除？', message: '刪除後無法復原，也無法找回任何資料。', confirmText: '永久刪除', danger: true })
    if (!final) return
    setDeleting(true)
    const res = await deleteAccount()
    if (!res.ok) {
      setDeleting(false)
      return toast(res.error)
    }
    toast('帳號已刪除')
    nav('/login', { replace: true })
  }

  const onAdd = async () => {
    onClose()
    const res = await addAccount()
    if (!res.ok) return toast(res.error)
    nav('/login', { replace: true })
  }

  const legal = (page: string) => (isNative ? SITE_ORIGIN : '') + page

  return (
    <>
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet sg-sheet sg-menu" role="dialog" aria-modal="true" aria-labelledby="sg-title" onClick={(e) => e.stopPropagation()}>
        <header className="sg-head">
          <button type="button" className="sg-close" onClick={onClose} aria-label="關閉"><IconClose width={24} height={24} /></button>
          <h2 id="sg-title">設定與動態</h2>
        </header>

        <SgGroup id="lounge" title="HOOPER 休息室">
          <Link to="/me/courts" className="sg-item" onClick={onClose}>
            <span className="sg-icon"><FigmaCourt width={44} /></span>收藏球場
          </Link>
          <Link to="/me/events" className="sg-item" onClick={onClose}>
            <span className="sg-icon"><FigmaBillboard /></span>刊登賽事
          </Link>
        </SgGroup>

        <SgGroup id="account" title="帳號與隱私">
          <NotificationsItem />
          <div className="sg-item static">
            <span className="sg-icon"><IconAccount /></span>帳號綁定
            <span className="sg-value">{PROVIDER_NAME[me.provider]}</span>
          </div>
          <button type="button" className="sg-item" onClick={() => setSub('blocked')}>
            <span className="sg-icon"><FigmaBlock /></span>已封鎖的用戶
            {(db.blocked?.length ?? 0) > 0 && <span className="sg-value">{db.blocked!.length}</span>}
          </button>
          {hasLiveActivities && <LiveActivitiesItem onOpen={() => setSub('live')} />}
        </SgGroup>

        <SgGroup id="support" title="支援與條款">
          <Link to="/guide" className="sg-item" onClick={onClose}>
            <span className="sg-icon"><IconGuide /></span>使用說明
          </Link>
          <a href={legal('/terms.html')} target="_blank" rel="noreferrer" className="sg-item">
            <span className="sg-icon"><FigmaTerms /></span>服務條款
          </a>
          <a href={legal('/privacy.html')} target="_blank" rel="noreferrer" className="sg-item">
            <span className="sg-icon"><FigmaPrivacy /></span>隱私權政策
          </a>
          <Link to="/me/feedback" className="sg-item" onClick={onClose}>
            <span className="sg-icon"><FigmaContactDev /></span>聯繫開發者
          </Link>
        </SgGroup>

        <SgGroup id="dev" title={admin ? '開發者/管理員' : '開發者'}>
          {admin && (
            <Link to="/admin" className="sg-item" onClick={onClose}>
              <span className="sg-icon"><FigmaBackEnd /></span>管理後台
            </Link>
          )}
          <div className="sg-item static">
            <span className="sg-icon"><FigmaVersion /></span>版本資訊
            <span className="sg-value">{APP_VERSION}</span>
          </div>
          {/* 評價我們: the same card the app puts up by itself (components/RatingPrompts.tsx), once 設定與動態 is closed */}
          <button
            type="button"
            className="sg-item"
            onClick={() => {
              onClose()
              setTimeout(openAppReview, 320)
            }}
          >
            <span className="sg-icon sg-icon-thumb"><IconThumbUp /></span>評價我們
          </button>
          <button type="button" className="sg-item" onClick={() => setSub('about')}>
            <span className="sg-icon"><FigmaAboutDev /></span>關於開發者
          </button>
        </SgGroup>

        <SgGroup id="sign" title="登入" className="sg-sign">
          <button type="button" className="sg-link add" onClick={onAdd}>新增帳號</button>
          <button type="button" className="sg-link danger" onClick={onLogout}>登出</button>
          <button type="button" className="sg-link danger" onClick={onDelete} disabled={deleting}>{deleting ? '刪除中…' : '刪除帳號'}</button>
        </SgGroup>
      </div>
    </div>
    {sub === 'blocked' && <BlockedSheet onClose={() => setSub(null)} />}
    {sub === 'live' && <LiveActivitiesSheet onClose={() => setSub(null)} />}
    {sub === 'about' && <AboutDevSheet onClose={() => setSub(null)} />}
    </>
  )
}

/** 設定與動態's groups fold away under their heading; which ones are folded is kept on this device. */
const SG_FOLDED_KEY = 'sg-folded'
function SgGroup({ id, title, className, children }: { id: string; title: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(() => {
    try { return !(JSON.parse(localStorage.getItem(SG_FOLDED_KEY) ?? '[]') as string[]).includes(id) } catch { return true }
  })
  const toggle = () => {
    const next = !open
    setOpen(next)
    try {
      const folded = new Set(JSON.parse(localStorage.getItem(SG_FOLDED_KEY) ?? '[]') as string[])
      if (next) folded.delete(id)
      else folded.add(id)
      localStorage.setItem(SG_FOLDED_KEY, JSON.stringify([...folded]))
    } catch { /* storage off: folding still works for now */ }
  }
  return (
    <section className={'sg-group' + (open ? ' open' : '')} aria-labelledby={`sg-g-${id}`}>
      <h3>
        <button type="button" id={`sg-g-${id}`} className="sg-fold" onClick={toggle} aria-expanded={open} aria-controls={`sg-b-${id}`}>
          {title}
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="m5 15 7-7 7 7" />
          </svg>
        </button>
      </h3>
      <div className="sg-body" id={`sg-b-${id}`} inert={!open}>
        <div className={'sg-body-in' + (className ? ' ' + className : '')}>{children}</div>
      </div>
    </section>
  )
}

/**
 * 動態島 (iOS app only): the switch turns every Live Activity on or off; the row itself opens a sheet
 * with a switch for each kind.
 */
function LiveActivitiesItem({ onOpen }: { onOpen: () => void }) {
  const { any } = useLivePrefs()
  return (
    <div className="sg-item sg-item-split">
      <button type="button" className="sg-item-open" onClick={onOpen}>
        <span className="sg-icon">
          <svg width="34" height="14" viewBox="0 0 34 14" fill="none" aria-hidden>
            <rect x="1" y="1" width="32" height="12" rx="6" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        </span>
        動態島
      </button>
      <button type="button" className={'toggle' + (any ? ' on' : '')} role="switch" aria-checked={any} aria-label="動態島" onClick={() => setLiveAll(!any)}>
        <i />
      </button>
    </div>
  )
}

/** 訊息通知: chat notifications on this device. iPhones need the app on the home screen first. */
function NotificationsItem() {
  const { pushOn, enablePush, disablePush } = useStore()
  const { confirm, toast } = useUI()
  const [busy, setBusy] = useState(false)

  const onTap = async () => {
    const support = pushSupport()
    if (support === 'ios-install') {
      await confirm({
        alert: true,
        title: '先把 HOOPERALLY. 加入主畫面',
        message: 'iPhone 需要從主畫面打開才能收到通知：\n1. 用 Safari 開啟本網站，點下方的「分享」按鈕\n2. 選「加入主畫面」\n3. 從主畫面打開 HOOPERALLY.，再回到這裡開啟通知',
        confirmText: '知道了',
      })
      return
    }
    if (support === 'in-app') {
      await confirm({
        alert: true,
        title: '請用瀏覽器開啟',
        message: 'LINE 等 App 內建的瀏覽器無法接收通知。請點右上角選單，改用 Safari 或 Chrome 開啟 HOOPERALLY. 再開啟通知。',
        confirmText: '知道了',
      })
      return
    }
    if (support === 'android-app') {
      toast('Android App 暫時還不支援通知，敬請期待')
      return
    }
    if (support === 'unsupported') {
      toast('這個瀏覽器不支援推播通知')
      return
    }
    setBusy(true)
    const r = pushOn ? await disablePush() : await enablePush()
    setBusy(false)
    if (!r.ok) toast(r.error)
    else toast(pushOn ? '已關閉訊息通知' : '已開啟訊息通知')
  }

  return (
    <button type="button" className="sg-item" onClick={onTap} disabled={busy} role="switch" aria-checked={pushOn}>
      <span className="sg-icon"><FigmaNotifications width={24} height={24} /></span>
      訊息通知
      <span className={'toggle' + (pushOn ? ' on' : '')} aria-hidden><i /></span>
    </button>
  )
}

/** Which login the account uses: Google's G, LINE's green badge or the Apple logo. */
function ProviderMark({ provider }: { provider: User['provider'] }) {
  if (provider === 'google') {
    return (
      <svg className="me-provider" width="22" height="22" viewBox="0 0 48 48" role="img" aria-label="Google 帳號">
        <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z" />
        <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
      </svg>
    )
  }
  if (provider === 'apple') return <AppleLogo className="me-provider" size={22} role="img" aria-hidden={false} aria-label="Apple 帳號" />
  return <img className="me-provider" src={lineLogo} width="22" height="22" alt="LINE 帳號" />
}

export const INTENSITY_SCALE: { id: Intensity; dot: string; text: string }[] = [
  { id: 'low', dot: 'LO', text: '純粹流汗、新手友善，節奏輕鬆無壓力' },
  { id: 'mid', dot: 'M', text: '具備基礎觀念與跑位，講求團隊配合與節奏' },
  { id: 'high', dot: 'HI', text: '系隊／校隊以上強度，高對抗、快節奏全力求勝' },
]

/** The fields of 基本資料, as typed (height and weight stay strings while editing). */
export function useProfileForm() {
  const { location } = useStore()
  const me = useMe()
  const [initial] = useState(() => ({
    displayName: me.displayName,
    handle: me.handle,
    height: me.height ? String(me.height) : '',
    weight: me.weight ? String(me.weight) : '',
    positions: me.positions,
    intensity: me.intensity,
    gender: me.gender,
    avatarHue: me.avatarHue,
    avatarUrl: me.avatarUrl,
    showBasicInfo: me.showBasicInfo,
    loc: location.label,
  }))
  const [f, setF] = useState(initial)
  const [gpsLoc, setGpsLoc] = useState<UserLocation | null>(null)
  const set: ProfileSetter = (k, v) => setF((s) => ({ ...s, [k]: v }))

  const height = Number(f.height)
  const weight = Number(f.weight)
  /** The first thing still wrong, or '' when the form can be saved. */
  const problem =
    !f.displayName.trim() ? '請輸入暱稱'
    : !/^[a-zA-Z0-9_.]{3,20}$/.test(f.handle.trim()) ? '用戶名稱需為 3–20 個英數字、底線或點'
    // 選填: empty is fine, a number must be in range
    : f.height && !(height >= 120 && height <= 230) ? '請輸入 120–230 之間的身高'
    : f.weight && !(weight >= 30 && weight <= 200) ? '請輸入 30–200 之間的體重'
    : f.positions.length === 0 ? '請至少選擇一個場上位置'
    : ''

  /** What to send to the server: only a newly picked photo, never the provider's URL. */
  const patch = () => {
    const { loc: _loc, avatarUrl, ...rest } = f
    return {
      ...rest,
      ...(avatarUrl !== initial.avatarUrl && avatarUrl ? { avatarUrl } : {}),
      displayName: f.displayName.trim(),
      handle: f.handle.trim(),
      height: f.height ? height : null,
      weight: f.weight ? weight : null,
    }
  }
  /** The 主場區域 picked, if it differs from the current one. */
  const pickedLocation = () => {
    if (f.loc === location.label) return undefined
    return gpsLoc?.label === f.loc ? gpsLoc : PRESET_LOCATIONS.find((l) => l.label === f.loc)
  }
  /** The profile as it would look once saved, for the live card preview. */
  const preview: User = { ...me, ...patch(), avatarUrl: f.avatarUrl, displayName: f.displayName || me.displayName, handle: f.handle, height: height || 0, weight: weight || 0 }

  return { f, set, initial, dirty: JSON.stringify(f) !== JSON.stringify(initial), problem, patch, pickedLocation, setGpsLoc, preview }
}
type ProfileForm = ReturnType<typeof useProfileForm>['f']
type ProfileSetter = <K extends keyof ProfileForm>(k: K, v: ProfileForm[K]) => void

/** Photo, 暱稱 and 用戶名稱. */
export function IdentitySection({ f, set }: { f: ProfileForm; set: ProfileSetter }) {
  const me = useMe()
  const { toast } = useUI()
  const fileRef = useRef<HTMLInputElement>(null)
  const [cropping, setCropping] = useState<File | null>(null)
  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) return toast('請選擇圖片檔')
    setCropping(file)
  }
  return (
    <section className="set-card set-ident">
      <div className="set-avatar">
        <Avatar key={f.avatarUrl} user={{ ...me, avatarUrl: f.avatarUrl, displayName: f.displayName || me.displayName }} size={150} />
        <button type="button" className="set-camera" onClick={() => fileRef.current?.click()} aria-label="上傳大頭貼">
          <FigmaCamera width={22} height={20} />
        </button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
      </div>
      {cropping && (
        <AvatarCropper
          file={cropping}
          onDone={(url) => { set('avatarUrl', url); setCropping(null) }}
          onCancel={() => setCropping(null)}
        />
      )}
      <div className="set-two">
        <label className="set-field">
          <span>暱稱</span>
          <input className="set-big" value={f.displayName} maxLength={20} onChange={(e) => set('displayName', e.target.value)} />
        </label>
        <label className="set-field">
          <span>用戶名稱</span>
          <input className="set-big set-handle" value={f.handle} autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={20} onChange={(e) => set('handle', e.target.value)} />
        </label>
      </div>
    </section>
  )
}

/** 主場區域: a district, or the device's location. */
export function HomeAreaSection({ f, set, setGpsLoc }: { f: ProfileForm; set: ProfileSetter; setGpsLoc: (l: UserLocation) => void }) {
  const { toast } = useUI()
  const [open, setOpen] = useState(false)
  const useGPS = () => {
    if (!isNative && !navigator.geolocation) return toast('此瀏覽器不支援定位')
    currentPosition().then(
      (l) => {
        setGpsLoc(l)
        set('loc', l.label)
        setOpen(false)
      },
      () => toast('無法取得定位，請改選地區'),
    )
  }
  return (
    <section className="set-card">
      <span className="set-label">主場區域</span>
      <button type="button" className="set-loc" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {f.loc}
        <span className={'set-chev' + (open ? ' open' : '')} aria-hidden>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7" /></svg>
        </span>
      </button>
      {open && (
        <DistrictMenu current={f.loc} onGPS={useGPS} onPick={(l) => { set('loc', l.label); setOpen(false) }} />
      )}
      <span className="set-hint">優先推薦你附近的球局</span>
    </section>
  )
}

/** 性別, 身高, 體重, 場上位置, 競技強度; with the 顯示在個人檔案 switch when `showToggle`. */
export function BasicInfoSection({ f, set, showToggle = true }: { f: ProfileForm; set: ProfileSetter; showToggle?: boolean }) {
  return (
    <section className={'set-card set-basic' + (showToggle ? '' : ' no-toggle')}>
      {showToggle && (
        <label className="set-show">
          顯示在個人檔案
          <button type="button" role="switch" aria-checked={f.showBasicInfo} className={'toggle' + (f.showBasicInfo ? ' on' : '')} onClick={() => set('showBasicInfo', !f.showBasicInfo)}>
            <i />
          </button>
        </label>
      )}

      <fieldset className="set-group">
        <legend className="set-label">性別</legend>
        <div className="set-choices">
          {(['male', 'female', 'other'] as Gender[]).map((g) => (
            <button type="button" key={g} className={'set-choice' + (f.gender === g ? ' on' : '')} aria-pressed={f.gender === g} onClick={() => set('gender', g)}>
              {g === 'other' ? '不願透露' : GENDER_LABEL[g]}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="set-two set-body-size">
        <label className="set-field set-unit">
          <span>身高<small className="set-optional">（選填）</small></span>
          <span className="set-unit-row">
            <input inputMode="numeric" maxLength={3} value={f.height} placeholder="180" onChange={(e) => set('height', e.target.value.replace(/\D/g, ''))} style={{ width: `${Math.max(3, f.height.length) + 0.4}ch` }} />
            <em>cm</em>
          </span>
        </label>
        <label className="set-field set-unit">
          <span>體重<small className="set-optional">（選填）</small></span>
          <span className="set-unit-row">
            <input inputMode="numeric" maxLength={3} value={f.weight} placeholder="75" onChange={(e) => set('weight', e.target.value.replace(/\D/g, ''))} style={{ width: `${Math.max(2, f.weight.length) + 0.4}ch` }} />
            <em>kg</em>
          </span>
        </label>
      </div>

      <fieldset className="set-group">
        <legend className="set-label">場上位置（可複選）</legend>
        <div className="set-choices">
          {(['G', 'F', 'C'] as Position[]).map((p) => {
            const on = f.positions.includes(p)
            return (
              <button type="button" key={p} className={'set-choice set-pos' + (on ? ' on' : '')} aria-pressed={on}
                onClick={() => set('positions', on ? f.positions.filter((x) => x !== p) : [...f.positions, p])}>{p}</button>
            )
          })}
        </div>
      </fieldset>

      <fieldset className="set-group">
        <legend className="set-label">競技強度</legend>
        <div className="set-scale" role="radiogroup" aria-label="競技強度">
          <span className="set-scale-line" aria-hidden />
          {INTENSITY_SCALE.map((it) => (
            <button type="button" key={it.id} role="radio" aria-checked={f.intensity === it.id} aria-label={INTENSITY_LABEL[it.id]}
              className={`set-level lv-${it.id}` + (f.intensity === it.id ? ' on' : '')} onClick={() => set('intensity', it.id)}>
              <span className="set-dot">{it.dot}</span>
              <span className="set-desc">{it.text}</span>
            </button>
          ))}
        </div>
      </fieldset>
    </section>
  )
}

/** 基本資料 (HOOPER PROFILE): everything on the profile card, edited and saved together. */
export function EditProfile() {
  const { updateMe, setLocation } = useStore()
  const nav = useNavigate()
  const { toast, confirm } = useUI()
  const { f, set, dirty, problem, patch, pickedLocation, setGpsLoc } = useProfileForm()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (problem) return setError(problem)
    setError('')
    setSaving(true)
    const r = await updateMe(patch())
    setSaving(false)
    if (!r.ok) return setError(r.error)
    const picked = pickedLocation()
    if (picked) setLocation(picked)
    toast('已儲存變更')
    nav('/me', { replace: true })
  }

  const back = async () => {
    if (!dirty || (await confirm({ title: '放棄這次的修改？', confirmText: '放棄', cancelText: '繼續編輯', danger: true }))) nav(-1)
  }

  return (
    <div className="set-page">
      <header className="gmap-head set-head">
        <button type="button" className="gmap-back" onClick={back} aria-label="返回"><IconBack width={26} height={26} /></button>
        <h1 className="gmap-title">
          <span className="wordmark">HOOPER PROFILE</span>
          <span className="gmap-sub">基本資料</span>
        </h1>
      </header>

      <form className="page set-body" onSubmit={submit} noValidate>
        <div className="set-col">
          <IdentitySection f={f} set={set} />
          <HomeAreaSection f={f} set={set} setGpsLoc={setGpsLoc} />

          <div className="set-foot">
            {error && <p className="form-error" role="alert">{error}</p>}
            {/* only once something has changed */}
            {(dirty || saving) && <button type="submit" className="set-save" disabled={saving}>{saving ? '儲存中…' : '儲存變更'}</button>}
          </div>
        </div>

        <BasicInfoSection f={f} set={set} />
      </form>
    </div>
  )
}

/* ---------- friends ---------- */

export function Friends() {
  const { db, acceptFriend } = useStore()
  const me = useMe()
  const { toast } = useUI()
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const friends = friendsOf(db, me.id)
  const requests = incomingRequests(db, me.id)
  const match = (u: User) => !q || u.displayName.toLowerCase().includes(q.toLowerCase()) || u.handle.toLowerCase().includes(q.toLowerCase())
  // People not yet connected, so the list can also be used to discover players: searched on the server,
  // which knows every player (the app only has those who concern you).
  const found = useUserSearch(q)
  const others = (found ?? []).filter((u) => u.id !== me.id && friendStatus(db, me.id, u.id) === 'none')
  // the newest friends and requests first, with rows of skeleton till then
  const fresh = useFresh()
  const searching = !!q.trim() && found === null

  return (
    <div className="set-page">
      <header className="gmap-head set-head">
        <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/me'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">FRIENDS</span>
          <span className="gmap-sub">好友</span>
        </h1>
        <span className="fr-count" aria-label={`${friends.length} 位好友`}>{friends.length}</span>
      </header>

      <div className="page fr-body">
        <label className="glass-search">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜尋名稱或帳號" aria-label="搜尋好友" type="search" />
          <IconSearch width={26} height={26} strokeWidth={2.2} />
        </label>

        {!fresh ? (
          <section className="section"><PeopleSkeleton rows={5} /></section>
        ) : (
        <div className="fresh-in">
        {requests.length > 0 && (
          <section className="section">
            <h2 className="section-title">好友邀請</h2>
            {requests.map((u) => (
              <div className="person-row" key={u.id}>
                <Link to={`/user/${u.id}`} className="person-main"><Avatar user={u} size={42} /><div><b>{u.displayName}</b><div className="muted small">@{u.handle}</div></div></Link>
                <button className="btn btn-small btn-primary" onClick={async () => {
                  const r = await acceptFriend(u.id)
                  if (!r.ok) toast(r.error)
                }}>接受</button>
              </div>
            ))}
          </section>
        )}

        <section className="section">
          {friends.filter(match).length === 0 ? (
            <Empty>{q ? '沒有符合的好友' : '還沒有好友，參加球局認識新球友吧！'}</Empty>
          ) : (
            friends.filter(match).map((u) => (
              <div className="person-row" key={u.id}>
                <Link to={`/user/${u.id}`} className="person-main"><Avatar user={u} size={42} /><div><b>{u.displayName}</b><div className="muted small">@{u.handle}</div></div></Link>
                <Link to={`/chat/${u.id}`} className="icon-btn friend-chat" aria-label={`私訊 ${u.displayName}`}><IconWalkie width={14} height={22} /></Link>
              </div>
            ))
          )}
        </section>

        </div>
        )}

        {fresh && searching && (
          <section className="section">
            <h2 className="section-title">其他球友</h2>
            <PeopleSkeleton rows={3} />
          </section>
        )}
        {fresh && others.length > 0 && (
          <section className="section">
            <h2 className="section-title">其他球友</h2>
            {others.map((u) => (
              <div className="person-row" key={u.id}>
                <Link to={`/user/${u.id}`} className="person-main"><Avatar user={u} size={42} /><div><b>{u.displayName}</b><div className="muted small">@{u.handle}</div></div></Link>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  )
}

/* ---------- game records ---------- */

/* ---------- other player's profile ---------- */

/** 好友: a filled circle with the check cut out. */
const IconCheckCircle = () => (
  <svg width={22} height={22} viewBox="0 0 24 24" aria-hidden>
    <circle cx="12" cy="12" r="11" fill="currentColor" />
    <path d="m7 12.3 3.3 3.3L17 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

export function UserProfile() {
  const { id } = useParams()
  const { db, sendFriendRequest, acceptFriend, removeFriend, sendMessage, blockUser, unblockUser } = useStore()
  const me = useMe()
  const nav = useNavigate()
  const { confirm, toast } = useUI()
  const [inviting, setInviting] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [reporting, setReporting] = useState(false)
  // someone the app has not loaded yet (e.g. a profile opened from a link) is fetched
  const { user, loading } = useUser(id)
  // their public cards, pairs and playlists: the skeleton stays until these are in too
  const shown = usePlayerShown(user && user.id !== me.id ? user.id : undefined)

  /** HOOPER PROFILE: the same while loading, so only what's under it changes (更多 once there's someone) */
  const head = (more: boolean) => (
    <header className="gmap-head set-head">
      <button type="button" className="gmap-back" onClick={() => nav(-1)} aria-label="返回"><IconBack width={26} height={26} /></button>
      <h1 className="gmap-title">
        <span className="wordmark">HOOPER PROFILE</span>
        <span className="gmap-sub">球友檔案</span>
      </h1>
      {more ? (
        <button type="button" className="gmap-back up-more" onClick={() => setMoreOpen(true)} aria-label="更多">
          <IconMore width={22} height={22} />
        </button>
      ) : <span className="gmap-back" aria-hidden />}
    </header>
  )

  if (!user) return <div className="screen"><TopBar />{loading ? <ProfileSkeleton /> : <Empty>找不到這位球友。</Empty>}</div>
  if (user.id === me.id) return <Navigate to="/me" replace />
  if (!shown) return <div className="set-page">{head(false)}<ProfileSkeleton /></div>

  const status = friendStatus(db, me.id, user.id)
  const blocked = (db.blocked ?? []).some((b) => b.id === user.id)

  const onBlock = async () => {
    setMoreOpen(false)
    if (blocked) {
      const r = await unblockUser(user.id)
      return toast(r.ok ? `已解除封鎖 ${user.displayName}` : r.error)
    }
    const sure = await confirm({
      title: `封鎖 ${user.displayName}？`,
      message: '對方將無法傳訊息給你、加你好友或加入你開的球局，你們也會互相看不到檔案與聊天紀錄。好友關係會一併解除。對方不會收到通知。',
      confirmText: '封鎖',
      danger: true,
    })
    if (!sure) return
    const r = await blockUser(user.id)
    toast(r.ok ? `已封鎖 ${user.displayName}` : r.error)
  }
  const recruiting = recruitingHostedBy(db, me.id).filter((g) => !g.playerIds.includes(user.id))

  const onFriend = async () => {
    if (status === 'none') {
      const r = await sendFriendRequest(user.id)
      toast(r.ok ? '已送出好友邀請' : r.error)
    } else if (status === 'outgoing') {
      // 再按一次＝收回邀請 (removeFriend deletes the pending row too)
      const r = await removeFriend(user.id)
      toast(r.ok ? '已收回好友邀請' : r.error)
    } else if (status === 'incoming') {
      const r = await acceptFriend(user.id)
      toast(r.ok ? '你們已成為好友' : r.error)
    } else if (status === 'friends') {
      if (await confirm({ title: `將 ${user.displayName} 從好友移除？`, confirmText: '移除', danger: true })) {
        const r = await removeFriend(user.id)
        if (!r.ok) toast(r.error)
      }
    }
  }

  const onInvite = () => {
    if (recruiting.length === 0) {
      toast('你目前沒有正在招募中的球局')
      return
    }
    setInviting(true)
  }

  const invite = async (gameId: string) => {
    const r = await sendMessage(user.id, { kind: 'game', text: '', gameId })
    if (!r.ok) return toast(r.error)
    nav(`/chat/${user.id}`)
  }

  const friendBtn = {
    none: { label: '加入好友', icon: <IconUserPlus width={20} height={20} /> },
    outgoing: { label: '已送出邀請', icon: null },
    incoming: { label: '接受邀請', icon: null },
    friends: { label: '好友', icon: <IconCheckCircle /> },
  }[status]

  return (
    <div className="set-page up-loaded">
      {head(true)}

      <div className="page pf-page me-layout up-layout">
        <div className="me-side">
          <PlayerCard user={user} own={false} />
          {blocked ? (
            <div className="up-blocked">
              <p>你已封鎖這位球友</p>
              <button type="button" className="glass-chip" onClick={onBlock}>解除封鎖</button>
            </div>
          ) : (
          // 好友 · 傳訊息 · 邀請打球 (the round one)
          <div className="up-actions">
            <button className={'up-btn' + (status === 'friends' || status === 'incoming' ? ' solid' : '') + (status === 'outgoing' ? ' pending' : '')} onClick={onFriend}>
              {friendBtn.icon} {friendBtn.label}
            </button>
            <Link to={`/chat/${user.id}`} className="up-btn">
              <IconWalkie width={13} height={20} /> 傳訊息
            </Link>
            <button className="up-btn up-round" onClick={onInvite} aria-label="邀請打球" title="邀請打球">
              <FigmaInvite width={30} height={17} />
            </button>
          </div>
          )}
        </div>
        {!blocked && <PlayerShelves shown={shown} name={user.displayName} />}
      </div>

      {moreOpen && (
        <div className="sheet-backdrop" onClick={() => setMoreOpen(false)}>
          <div className="sheet glass-sheet" role="dialog" aria-modal="true" aria-label={`${user.displayName} 的選項`} onClick={(e) => e.stopPropagation()}>
            <div className="stack-8">
              <button className="sheet-option" onClick={() => { setMoreOpen(false); setReporting(true) }}>
                <b className="pl-danger">檢舉 {user.displayName}</b>
              </button>
              <button className="sheet-option" onClick={onBlock}>
                <b className={blocked ? '' : 'pl-danger'}>{blocked ? '解除封鎖' : `封鎖 ${user.displayName}`}</b>
              </button>
            </div>
          </div>
        </div>
      )}
      {reporting && <ReportUserSheet user={user} onClose={() => setReporting(false)} />}

      {inviting && (
        <div className="sheet-backdrop" onClick={() => setInviting(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="inv-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="inv-title">邀請 {user.displayName} 加入</h2>
            <div className="stack-8">
              {recruiting.map((g) => (
                <button key={g.id} className="sheet-option" onClick={() => invite(g.id)}>
                  <b>{g.title}</b>
                  <span className="muted small">{g.date} {g.startTime} · {g.playerIds.length}/{g.capacity} 人</span>
                </button>
              ))}
            </div>
            <button className="btn btn-ghost btn-block" onClick={() => setInviting(false)}>取消</button>
          </div>
        </div>
      )}
    </div>
  )
}
