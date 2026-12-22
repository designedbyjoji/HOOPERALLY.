import { useEffect, useState } from 'react'
import type { Game } from '../types'
import { Seats } from '../components/ui'
import { Bounce, ChatSkeleton, HOOP_MS, HoopDrop, ProfileSkeleton, RALLY_MS, RallyOverlay, WordmarkLoader, wait } from '../components/Loader'
import type { RallyPhase } from '../components/Loader'

/**
 * 動畫預覽 (#/motion): plays every loading animation with a pretend server, so they can be tried in the
 * Simulator or on a phone without creating or joining real games. Only in a build made with
 * VITE_MOTION_DEMO=1 (App.tsx adds the route, main.tsx opens it); normal builds leave this file out.
 */
export function MotionDemo() {
  const [rally, setRally] = useState<{ phase: RallyPhase; quick: boolean } | null>(null)
  const [joined, setJoined] = useState(5)
  const [joining, setJoining] = useState(false)
  const [justJoined, setJustJoined] = useState(false)
  const [skel, setSkel] = useState<'profile' | 'chat' | null>(null)

  useEffect(() => {
    if (!justJoined) return
    const t = setTimeout(() => setJustJoined(false), HOOP_MS)
    return () => clearTimeout(t)
  }, [justJoined])

  /** The same sequence GameForm runs, with a server that answers after `server` ms. */
  const runRally = async (server: number, ok: boolean, quick = false) => {
    setRally({ phase: 'working', quick })
    await Promise.all([wait(server), wait(quick ? RALLY_MS.quick : RALLY_MS.draw)])
    if (!ok) {
      setRally({ phase: 'failed', quick })
      await wait(RALLY_MS.fail)
      return setRally(null)
    }
    setRally({ phase: 'done', quick })
    await wait(RALLY_MS.done)
    setRally({ phase: 'leaving', quick })
    await wait(RALLY_MS.leave)
    setRally(null)
  }

  const join = async () => {
    setJoining(true)
    await wait(900)
    setJoining(false)
    setJoined((n) => (n >= 10 ? 5 : n + 1))
    setJustJoined(true)
  }

  const game: Game = {
    id: 'demo', title: '', hostId: '', courtId: '', date: '', startTime: '', endTime: '', intensity: 'mid',
    capacity: 10, fee: 0, notes: '', createdAt: 0, playerIds: Array.from({ length: joined }, (_, i) => String(i)),
  }

  if (skel) {
    return (
      <div className="md-page" onClick={() => setSkel(null)}>
        {skel === 'profile' ? <ProfileSkeleton /> : <ChatSkeleton />}
        <p className="md-hint">點一下返回</p>
      </div>
    )
  }

  return (
    <div className="md-page">
      <h1 className="md-title">動畫預覽</h1>
      <p className="md-hint">假的伺服器，不會建立或加入真的球局</p>

      <section className="md-sec">
        <h2>建立球局</h2>
        <div className="md-btns">
          <button className="btn btn-primary" onClick={() => runRally(300, true)}>建立（伺服器快）</button>
          <button className="btn btn-ghost" onClick={() => runRally(3500, true)}>建立（伺服器慢 3 秒）</button>
          <button className="btn btn-ghost" onClick={() => runRally(800, false)}>建立失敗</button>
          <button className="btn btn-ghost" onClick={() => runRally(300, true, true)}>儲存變更（編輯）</button>
        </div>
      </section>

      <section className="md-sec">
        <h2>加入球局</h2>
        <div className={'md-join' + (justJoined ? ' just-joined' : '')}>
          <span className="gd-people gd-people-static"><Seats game={game} /><span className="gd-people-count">{joined}人已加入</span></span>
        </div>
        <div className="gd-actions">
          {justJoined ? (
            <div className="gd-joined" role="status"><HoopDrop /><span>已加入</span></div>
          ) : (
            <button className="btn btn-primary btn-block" onClick={join} disabled={joining}>{joining ? <><Bounce />加入中</> : '加入球局'}</button>
          )}
        </div>
      </section>

      <section className="md-sec">
        <h2>匯出與處理</h2>
        <WordmarkLoader label="影片處理中" />
        <div className="md-btns">
          <button className="ts-split st-export" disabled><Bounce />產生中</button>
        </div>
      </section>

      <section className="md-sec">
        <h2>載入中：骨架畫面</h2>
        <div className="md-btns">
          <button className="btn btn-ghost" onClick={() => setSkel('profile')}>球友檔案</button>
          <button className="btn btn-ghost" onClick={() => setSkel('chat')}>聊天室</button>
        </div>
      </section>

      <button className="btn btn-ghost btn-block" onClick={() => { location.hash = '#/'; location.reload() }}>回到 App</button>

      {rally && <RallyOverlay phase={rally.phase} quick={rally.quick} working={rally.quick ? '儲存中' : '建立球局中'} done={rally.quick ? '球局已更新' : '球局已建立'} />}
    </div>
  )
}
