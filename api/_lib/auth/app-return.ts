/**
 * GET /api/auth/app-return?code=…&state=…
 *
 * The OAuth redirect URI for the iOS / Android app (Google and LINE only accept https callbacks).
 * It hands the provider's answer on to the app's own URL scheme, where the system login sheet
 * (ASWebAuthenticationSession / Custom Tabs) catches it and gives it back to the app.
 * The code alone is useless: redeeming it needs the PKCE verifier that never left the app.
 */
import { APP_SCHEME } from '../oauth.js'

export function GET(request: Request): Response {
  const params = new URL(request.url).searchParams
  // Vercel adds the dynamic segment of api/auth/[route].ts to the query; it's not the provider's.
  params.delete('route')
  const query = params.size ? `?${params}` : ''
  return new Response(null, {
    status: 302,
    headers: { location: `${APP_SCHEME}://auth${query}`, 'cache-control': 'no-store' },
  })
}
