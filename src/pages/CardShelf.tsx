import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { OwnCardViewer } from '../components/KeptCards'
import { MAX_CARDS } from '../lib/playerCard'
import { IconBack, IconPlus } from '../components/Icons'
import silhouette from '../assets/card-silhouette.png'

/**
 * 球員卡收藏 (CARD COLLECTION), in the 休息室: the finished cards this account kept from 球員卡生成器
 * (their two pictures, in the account). Each can be shown on the HOOPER 檔案 or deleted; to change one,
 * make a new card in the generator (the photos it was made from were never uploaded).
 */
export function CardShelf() {
  const { db } = useStore()
  const nav = useNavigate()
  const cards = db.cards ?? []
  const [viewingId, setViewingId] = useState<string | null>(null)

  return (
    <div className="set-page">
      <header className="gmap-head set-head">
        <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/me'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">CARD COLLECTION</span>
          <span className="gmap-sub">球員卡收藏</span>
        </h1>
        <span className={'cs-count' + (cards.length >= MAX_CARDS ? ' full' : '')} aria-label={`已收藏 ${cards.length} 張，最多 ${MAX_CARDS} 張`}>
          {cards.length}/{MAX_CARDS}
        </span>
      </header>

      <div className="page cs-body">
        <p className="cs-note">
          收藏已完成的卡片，存在你的球員檔案裡。每個帳號最多收藏 {MAX_CARDS} 張。
        </p>

        <div className="cs-grid">
          {cards.map((c) => {
            // one word a line, as on the card's own name plate
            const lines = nameLines(c.name || '未命名')
            const tag = c.hidden ? <em className="cs-tag down">已下架</em> : c.isPublic ? <em className="cs-tag">公開</em> : null
            return (
              <button key={c.id} type="button" className="cs-card" onClick={() => setViewingId(c.id)} aria-label={`${c.name || '未命名'}，查看球員卡`}>
                <img src={c.front} alt="" loading="lazy" />
                <span className="cs-name">
                  {lines.map((l, i) => <span key={i} className="cs-line">{l}</span>)}
                  {tag}
                </span>
              </button>
            )
          })}
          {cards.length < MAX_CARDS && (
            <Link to="/card" className="cs-card cs-new">
              <span className="cs-new-pic">
                <img src={silhouette} alt="" />
                <IconPlus width={26} height={26} strokeWidth={2} />
              </span>
              <span className="cs-new-label">製作新球員卡</span>
            </Link>
          )}
        </div>
      </div>

      {viewingId && <OwnCardViewer cardId={viewingId} onClose={() => setViewingId(null)} />}
    </div>
  )
}

/** The name split at its first space (JO / TSENG), the rest kept on the second line. */
function nameLines(name: string): string[] {
  const words = name.trim().split(/\s+/)
  return words.length > 1 ? [words[0], words.slice(1).join(' ')] : words
}
