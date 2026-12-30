import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Court, Game } from '../types'
import { isPast } from '../lib/utils'
import { rememberReturn } from '../lib/returnTo'
import { GameInfoCard } from '../components/GameInfoCard'
import type { CardHost } from '../components/GameInfoCard'
import { Empty } from '../components/ui'
import { GameSkeleton } from '../components/Loader'
import { IconBack } from '../components/Icons'
import { apiUrl } from '../lib/native'

type Loaded = { game: Game; court: Court; host: CardHost | null; joined: number }

/**
 * 球局資訊 for someone without an account (opened from a shared link or QR code): the same card, read
 * only, with no roster and no host profile. Joining asks them to sign in or sign up first; afterwards
 * they come straight back here (see returnTo).
 */
export function PublicGame({ id }: { id: string }) {
  const nav = useNavigate()
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    fetch(apiUrl(`/api/game?id=${encodeURIComponent(id)}`))
      .then(async (res) => {
        const body = await res.json().catch(() => ({}))
        if (!live) return
        if (!res.ok) return setError(body.error || '讀取球局失敗')
        const g = body.game as Omit<Game, 'playerIds'>
        // only the count is public: stand-in ids so the seats draw right
        const playerIds = Array.from({ length: body.joined as number }, (_, i) => `p${i}`)
        setData({ game: { ...g, playerIds }, court: body.court, host: body.host, joined: body.joined })
      })
      .catch(() => { if (live) setError('網路連線失敗，請稍後再試') })
    return () => { live = false }
  }, [id])

  const signIn = () => {
    rememberReturn(`/game/${id}`)
    nav('/login')
  }

  const past = data ? isPast(data.game) : false
  const full = data ? data.joined >= data.game.capacity : false

  return (
    <div className="set-page">
      <header className="gmap-head set-head">
        <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/login'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">GAME INFO.</span>
          <span className="gmap-sub">球局資訊</span>
        </h1>
      </header>

      <div className="page gd-body">
        {error ? (
          <Empty>{error === '找不到這個球局' ? '這個球局不存在或已被取消。' : error}</Empty>
        ) : !data ? (
          <GameSkeleton />
        ) : (
          <div className="fresh-in gd-body-in">
            <GameInfoCard game={data.game} court={data.court} host={data.host} joined={data.joined} />
            <div className="gd-actions">
              {past ? (
                <button className="btn btn-ghost btn-block" disabled>球局已結束</button>
              ) : (
                <button className="btn btn-primary btn-block" onClick={signIn}>
                  {full ? '登入查看更多' : '登入 / 註冊後加入球局'}
                </button>
              )}
            </div>
            {!past && <p className="pg-note">加入 HOOPERALLY. 就能報名球局、聯絡發起人。</p>}
          </div>
        )}
      </div>
    </div>
  )
}
