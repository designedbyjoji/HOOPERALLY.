import { matchPath } from 'react-router-dom'

/** Pages that show the bottom tab bar on phones. Tablet / desktop always show the side nav. */
const PHONE_TABS = ['/', '/create', '/me', '/me/records', '/me/courts', '/me/shoes', '/chats', '/notifications', '/me/edit', '/me/feedback', '/events/new', '/me/events', '/me/events/:id/edit', '/admin']

export function showsTabBar(pathname: string): boolean {
  return PHONE_TABS.some((p) => matchPath({ path: p, end: true }, pathname))
}
