/**
 * MANAMED ID の認可コード + PKCE。ブラウザだけで行う(秘密を持たないアプリ・認証方式 none)。
 * 1. startLogin: 認可の画面へ移る(戻り先・verifier・state・nonce は sessionStorage に置く)
 * 2. completeLogin: 戻ってきた code を token にかえ、id_token を返す。MANAMED の token はすぐ撤回する
 *    (以後のログインの状態は Firebase が持つ。MANAMED からは ID 以外を受け取らない)
 */
import { oidcEnv, redirectUri } from './config'
import { codeChallenge, randomToken, sha256Hex } from './pkce'

const _PENDING = 'cet:login'

interface Pending {
  verifier: string
  state: string
  nonce: string
  returnTo: string
}

export interface LoginResult {
  idToken: string
  nonce: string
  returnTo: string
}

export function loginAvailable(): boolean {
  return oidcEnv(location.hostname).clientId !== ''
}

/** 戻り先は同じサイトの中のパスだけ(外へ飛ばさない) */
export function safeReturnTo(path: string): string {
  return path.startsWith('/') && !path.startsWith('//') ? path : '/'
}

export async function startLogin(returnTo: string): Promise<void> {
  const env = oidcEnv(location.hostname)
  const pending: Pending = {
    verifier: randomToken(48),
    state: randomToken(),
    nonce: randomToken(),
    returnTo: safeReturnTo(returnTo)
  }
  sessionStorage.setItem(_PENDING, JSON.stringify(pending))
  const url = new URL('/auth/authorize', env.issuer)
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: env.clientId,
    redirect_uri: redirectUri(location.origin),
    scope: 'openid',
    state: pending.state,
    // MANAMED にはハッシュを送り、Firebase には元の値を渡す(Firebase は id_token の nonce = SHA-256(元の値)を確かめる)
    nonce: await sha256Hex(pending.nonce),
    code_challenge: await codeChallenge(pending.verifier),
    code_challenge_method: 'S256'
  }).toString()
  location.assign(url.href)
}

function _takePending(): Pending | null {
  const raw = sessionStorage.getItem(_PENDING)
  sessionStorage.removeItem(_PENDING)
  return raw ? (JSON.parse(raw) as Pending) : null
}

async function _post(
  url: string,
  body: Record<string, string>,
  options: { keepalive?: boolean } = {}
): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
    ...options
  })
}

/** 認可から戻ったときの URL(search)を受け取る。断られた・state が違うときは例外 */
export async function completeLogin(search: string): Promise<LoginResult> {
  const params = new URLSearchParams(search)
  const pending = _takePending()
  if (params.get('error')) throw new Error(params.get('error') ?? 'access_denied')
  const code = params.get('code')
  if (!pending || !code || params.get('state') !== pending.state) throw new Error('invalid_state')
  const env = oidcEnv(location.hostname)
  // RFC 9207: 応答した認可サーバーが、送った先と同じか
  const iss = params.get('iss')
  if (iss !== null && iss !== env.issuer) throw new Error('invalid_issuer')
  const response = await _post(new URL('/oauth/token', env.issuer).href, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri(location.origin),
    code_verifier: pending.verifier,
    client_id: env.clientId
  })
  if (!response.ok) throw new Error(`token_${response.status}`)
  const tokens = (await response.json()) as { id_token?: string; refresh_token?: string }
  if (!tokens.id_token) throw new Error('no_id_token')
  if (tokens.refresh_token) {
    // MANAMED の API は使わないので、すぐ撤回する(失敗してもログインは続ける)。
    // ログインが済むとすぐ元のページへ移るので、ページを離れても送り切る(keepalive)
    void _post(
      new URL('/oauth/revoke', env.issuer).href,
      {
        token: tokens.refresh_token,
        token_type_hint: 'refresh_token',
        client_id: env.clientId
      },
      { keepalive: true }
    ).catch(() => {})
  }
  return { idToken: tokens.id_token, nonce: pending.nonce, returnTo: pending.returnTo }
}
