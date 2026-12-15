import { useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { statsOf } from '../lib/selectors'
import { renderProfileStory } from '../lib/profileStory'
import type { User } from '../types'
import { IconShareOut, ShareOutMenu } from './ShareGame'

/** The full link to a player's profile, as shared. */
const profileUrl = (id: string) => `${window.location.origin}/#/user/${id}`

/** 分享球員卡: LINE / Instagram (限時動態 or 訊息) / the phone's own share menu. */
export function ShareProfileButton({ user, location }: { user: User; location?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="me-action" onClick={() => setOpen(true)}>
        <IconShareOut /> 分享球員卡
      </button>
      {open && <ProfileShareMenu user={user} location={location} onClose={() => setOpen(false)} />}
    </>
  )
}

function ProfileShareMenu({ user, location, onClose }: { user: User; location?: string; onClose: () => void }) {
  const story = useProfileStory(user, location)
  return (
    <ShareOutMenu
      heading="分享球員卡"
      title={`${user.displayName} 的 HOOPER 球員卡`}
      text={`來看看我的 HOOPER 球員卡！${user.displayName}${user.handle ? ` @${user.handle}` : ''}`}
      url={profileUrl(user.id)}
      linkName="球員卡連結"
      story={story}
      onClose={onClose}
    />
  )
}

/**
 * The story image as a file, drawn as soon as the menu opens: the phone's share menu must open straight
 * from a tap, with no waiting in between, or the browser blocks it. null until ready (or if it failed).
 */
function useProfileStory(user: User, location?: string): File | null {
  const { db } = useStore()
  const { friends, games, wins, losses } = statsOf(db, user.id)
  const [file, setFile] = useState<File | null>(null)
  useEffect(() => {
    let live = true
    renderProfileStory(user, { friends, games, wins, losses }, location).then(
      (b) => { if (live) setFile(new File([b], `hooperally-${user.handle || user.id}.png`, { type: 'image/png' })) },
      () => { /* no image: the other options still share the link */ },
    )
    return () => { live = false }
  }, [user, location, friends, games, wins, losses])
  return file
}
