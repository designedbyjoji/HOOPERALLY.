import { useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { renderKeptCardStory } from '../lib/playerCard'
import type { KeptCard } from '../types'
import { ShareOutMenu, ShareSheet } from './ShareGame'

/**
 * 分享球員卡 for a 球員卡收藏 card (the same sheet as 球員卡生成器's): send it to friends in chat (the
 * message only names the card: its pictures stay where they are in Blob storage), or the side that was
 * showing as a picture (LINE, Instagram 訊息, 分享到…) or a 限時動態, both drawn from its saved picture.
 */
export function KeptCardShareSheet({ card, side, onClose }: { card: KeptCard; side: 'front' | 'back'; onClose: () => void }) {
  const { shareCard } = useStore()
  return (
    <ShareSheet
      onSend={(ids) => shareCard(card.id, ids)}
      emptyHint="搜尋球友的名字，或用「分享到…」傳出去"
      onClose={onClose}
      out={(close) => <KeptCardOutMenu card={card} side={side} onClose={close} />}
    />
  )
}

const fileBase = (card: KeptCard) =>
  'hooper-card-' + (card.name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || card.id)

/** 分享到…: the picture and the story are made when the menu opens: the phone's share menu must open straight from a tap. */
function KeptCardOutMenu({ card, side, onClose }: { card: KeptCard; side: 'front' | 'back'; onClose: () => void }) {
  const [image, setImage] = useState<File | null>(null)
  const [story, setStory] = useState<File | null>(null)
  useEffect(() => {
    let live = true
    const url = card[side]
    const base = fileBase(card)
    pictureFile(url, `${base}-${side}.jpg`).then((f) => live && setImage(f), () => undefined)
    renderKeptCardStory(url, base).then((f) => live && setStory(f), () => undefined)
    return () => { live = false }
  }, [card, side])
  const name = card.name.trim() || '我'
  return (
    <ShareOutMenu
      heading={`分享球員卡${side === 'front' ? '正面' : '反面'}`}
      title={`${name} 的 HOOPER CARD`}
      text={`${name} 的 HOOPER CARD — HOOPERALLY.`}
      story={story}
      image={image}
      onClose={onClose}
    />
  )
}

/**
 * A saved card picture (Blob storage URL) as a file to share. Drawn through a canvas rather than fetched:
 * in the app, fetch() goes through the phone's native HTTP, which doesn't hand back pictures as files.
 */
function pictureFile(url: string, name: string): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      c.getContext('2d')!.drawImage(img, 0, 0)
      c.toBlob((b) => (b ? resolve(new File([b], name, { type: 'image/jpeg' })) : reject(new Error('toBlob failed'))), 'image/jpeg', 0.92)
    }
    img.onerror = reject
    img.src = url
  })
}
