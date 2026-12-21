/**
 * Sign-in from the iOS / Android app: Google and LINE run a normal OAuth code flow with PKCE in the
 * phone's system login sheet, and the server redeems the code with the provider's client secret.
 */

/** The app's URL scheme (Info.plist CFBundleURLSchemes, AndroidManifest intent filter). */
export const APP_SCHEME = 'hooperally'

/** The redirect URI registered with Google and LINE for the app. Must match the one the app sent. */
export const appReturnUrl = (request: Request) => new URL('/api/auth/app-return', request.url).href

export interface CodeExchange {
  code: string
  codeVerifier: string
}

/** { code, codeVerifier } from a request body, or null when it is not an app code login. */
export function readCodeExchange(body: Record<string, unknown>): CodeExchange | null {
  const { code, codeVerifier } = body
  if (typeof code !== 'string' || !code || typeof codeVerifier !== 'string' || codeVerifier.length < 43) return null
  return { code, codeVerifier }
}

/** Redeem an authorization code at a provider's token endpoint; returns its ID token or null. */
export async function redeemCode(
  tokenEndpoint: string,
  request: Request,
  exchange: CodeExchange,
  clientId: string,
  clientSecret: string,
): Promise<string | null> {
  const res = await fetch(tokenEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: exchange.code,
      code_verifier: exchange.codeVerifier,
      redirect_uri: appReturnUrl(request),
      client_id: clientId,
      client_secret: clientSecret,
    }),
  })
  if (!res.ok) {
    console.error('OAuth code exchange failed', tokenEndpoint, res.status, await res.text().catch(() => ''))
    return null
  }
  const data = (await res.json()) as { id_token?: string }
  return data.id_token || null
}
