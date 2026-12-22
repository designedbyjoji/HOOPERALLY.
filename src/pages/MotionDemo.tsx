import { useEffect, useState } from 'react'
import type { Game } from '../types'
import { Seats } from '../components/ui'
import { PRINT_MS, TicketPrint } from '../components/TicketPrint'
import type { PrintPhase } from '../components/TicketPrint'
import { BallSpin, ChatSkeleton, Dribble, ProfileSkeleton, Swish, SWISH_MS, wait } from '../components/Loader'

/**
 * 動畫預覽 (#/motion): plays every loading animation with a pretend server, so they can be tried in the
 * Simulator without creating or joining real games. Only in a build made with VITE_MOTION_DEMO=1
 * (App.tsx adds the route, main.tsx opens it); normal builds leave this file out.
 */
export function MotionDemo() {
  const [print, setPrint] = useState<{ phase: PrintPhase; quick: boolean } | null>(null)
  const [joined, setJoined] = useState(5)
  const [joining, setJoining] = useState(false)
  const [swish, setSwish] = useState(false)
  const [skel, setSkel] = useState<'profile' | 'chat' | null>(null)

  useEffect(() => {
    if (!swish) return
    const t = setTimeout(() => setSwish(false), SWISH_MS)
    return () => clearTimeout(t)
  }, [swish])

  /** The same sequence GameForm runs, with a server that answers after `server` ms. */
  const runPrint = async (server: number, ok: boolean, quick = false) => {
    setPrint({ phase: 'printing', quick })
    await Promise.all([wait(server), wait(quick ? PRINT_MS.quick : PRINT_MS.feed)])
    if (!ok) {
      setPrint({ phase: 'failed', quick })
      await wait(PRINT_MS.fail)
      return setPrint(null)
    }
    setPrint({ phase: 'stamped', quick })
    await wait(PRINT_MS.stamp)
    setPrint({ phase: 'leaving', quick })
    await wait(PRINT_MS.leave)
    setPrint(null)
  }

  const join = async () => {
    setJoining(true)
    await wait(600)
    setJoining(false)
    setJoined((n) => (n >= 10 ? 5 : n + 1))
    setSwish(true)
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
        <h2>建立球局：出票</h2>
        <div className="md-btns">
          <button className="btn btn-primary" onClick={() => runPrint(300, true)}>建立（伺服器快）</button>
          <button className="btn btn-ghost" onClick={() => runPrint(3200, true)}>建立（伺服器慢 3 秒）</button>
          <button className="btn btn-ghost" onClick={() => runPrint(600, false)}>建立失敗</button>
          <button className="btn btn-ghost" onClick={() => runPrint(300, true, true)}>儲存變更（編輯）</button>
        </div>
      </section>

      <section className="md-sec">
        <h2>加入球局：球進框</h2>
        <div className={'md-join' + (swish ? ' just-joined' : '')}>
          <span className="gd-people gd-people-static"><Seats game={game} /><span className="gd-people-count">{joined}人已加入</span></span>
        </div>
        <div className="md-btns">
          <button className="btn btn-primary" onClick={join} disabled={joining || swish}>
            {joining ? <><BallSpin /> 加入中</> : '加入球局'}
          </button>
        </div>
      </section>

      <section className="md-sec">
        <h2>匯出：運球</h2>
        <div className="md-row">
          <Dribble label="產生卡片中…" />
          <Dribble label="影片處理中…" size={40} />
        </div>
        <div className="md-btns">
          <button className="ts-split st-export" disabled><BallSpin size={20} />產生中…</button>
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

      {print && <TicketPrint phase={print.phase} quick={print.quick} title="週五夜間全場鬥牛" when="2026.12.25  19:00 - 21:00" place="永和國小籃球場" />}
      {swish && <Swish />}
    </div>
  )
}
