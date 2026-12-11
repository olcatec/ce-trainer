/** PKCE(S256)・state・nonce を作る。ブラウザの Web Crypto を使う */

function _base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 推測できない文字列(既定 32 バイト → 43 文字) */
export function randomToken(bytes = 32): string {
  return _base64Url(crypto.getRandomValues(new Uint8Array(bytes)))
}

/** code_verifier から code_challenge(S256)を作る */
export async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return _base64Url(new Uint8Array(digest))
}

/** 文字列の SHA-256 を 16 進(小文字)で返す。Firebase は id_token の nonce がこの形(元の nonce のハッシュ)であることを確かめる */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}
