/**
 * /api/auth/<route> — every sign-in endpoint in one Vercel Function.
 *
 * The Hobby plan allows at most 12 functions per deployment, so instead of one file per endpoint the
 * handlers live in api/_lib/auth/ (not deployed on their own) and this dynamic route picks one by
 * the last path segment. The URLs are unchanged:
 *   POST /api/auth/google      Google (website ID token, or app code + PKCE)
 *   POST /api/auth/line        LINE   (website LIFF tokens, or app code + PKCE)
 *   POST /api/auth/apple       Sign in with Apple (iOS app)
 *   GET  /api/auth/app-return  OAuth redirect for the app, bounces to hooperally://auth
 *   GET  /api/auth/me          signed-in user id
 *   POST /api/auth/logout      sign the active account out (others on the device stay)
 *   POST /api/auth/delete      delete the account and everything in it
 *   GET  /api/auth/accounts    accounts signed in on this device (多帳號)
 *   POST /api/auth/switch      switch to one of them, or step out to add another
 */
import * as accounts from '../_lib/auth/accounts.js'
import * as appReturn from '../_lib/auth/app-return.js'
import * as apple from '../_lib/auth/apple.js'
import * as deleteAccount from '../_lib/auth/delete.js'
import * as google from '../_lib/auth/google.js'
import * as line from '../_lib/auth/line.js'
import * as logout from '../_lib/auth/logout.js'
import * as me from '../_lib/auth/me.js'
import * as switchAccount from '../_lib/auth/switch.js'
import { json } from '../_lib/session.js'

type Handler = (request: Request) => Response | Promise<Response>
type Method = 'GET' | 'POST'

const ROUTES: Record<string, Partial<Record<Method, Handler>>> = {
  accounts,
  'app-return': appReturn,
  apple,
  delete: deleteAccount,
  google,
  line,
  logout,
  me,
  switch: switchAccount,
}

function dispatch(method: Method): Handler {
  return (request) => {
    const name = new URL(request.url).pathname.replace(/\/+$/, '').split('/').pop() ?? ''
    const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : undefined
    if (!route) return json({ error: 'Not found' }, { status: 404 })
    const handler = route[method]
    if (!handler) return json({ error: 'Method not allowed' }, { status: 405 })
    return handler(request)
  }
}

export const GET = dispatch('GET')
export const POST = dispatch('POST')
