import { useNavigate } from 'react-router-dom'
import { IconBack } from '../components/Icons'

/** 關於 HOOPERALLY. 球聚 — opened from the card on Home. Content to come. */
export function About() {
  const nav = useNavigate()
  return (
    <div className="page">
      <header className="gmap-head set-head">
        <button type="button" className="gmap-back" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} aria-label="返回">
          <IconBack width={26} height={26} />
        </button>
        <h1 className="gmap-title">
          <span className="wordmark">ABOUT</span>
          <span className="gmap-sub">關於 HOOPERALLY. 球聚</span>
        </h1>
      </header>
      <p className="about-soon">內容準備中</p>
    </div>
  )
}
