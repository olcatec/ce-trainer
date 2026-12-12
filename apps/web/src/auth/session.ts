/**
 * Firebase Authentication(Identity Platform)のログインの状態。使うときに初めて読む。
 * ページを開くたびに Auth を読まないよう、ログイン中かを localStorage の印(cet:signed-in)でも持つ。
 */
import type { Auth, User } from 'firebase/auth'
import { getFirebaseApp } from '@/firebase/app'
import { oidcEnv } from './config'

const _FLAG = 'cet:signed-in'
let _auth: Promise<Auth> | null = null

async function _init(): Promise<Auth> {
  // App Check は始めない(ログインは App Check が必須ではない。始めると、ログインの通信が reCAPTCHA の準備を待つ。firebase/app.ts)
  const [app, auth] = await Promise.all([getFirebaseApp(), import('firebase/auth')])
  // ポップアップ・リダイレクトは使わない(iframe を読まない)。ログインの状態は IndexedDB に置く
  const instance = auth.initializeAuth(app, { persistence: auth.indexedDBLocalPersistence })
  auth.onAuthStateChanged(instance, user => {
    _setFlag(user !== null)
    if (user) void _dropOtherUsersCache(user.uid)
  })
  return instance
}

function _setFlag(signedIn: boolean): void {
  try {
    if (signedIn) localStorage.setItem(_FLAG, '1')
    else localStorage.removeItem(_FLAG)
  } catch {
    // 保存できない端末では、毎回 Auth を読んで確かめる
  }
}

/** プロフィールの要約(ヘッダーの Lv の札など)が別の人のものなら消す(同じブラウザで人が替わったとき) */
async function _dropOtherUsersCache(uid: string): Promise<void> {
  const { clearProfileCache, readProfileCache } = await import('@/gamification/cache')
  const cache = readProfileCache()
  if (cache && cache.uid !== uid) clearProfileCache()
}

/** ログインしていそうか(印だけで判断する。確かめるには currentUser) */
export function maybeSignedIn(): boolean {
  try {
    return localStorage.getItem(_FLAG) === '1'
  } catch {
    return false
  }
}

export function getAuthInstance(): Promise<Auth> {
  _auth ??= _init().catch((error: unknown) => {
    _auth = null
    throw error
  })
  return _auth
}

/** MANAMED の id_token で Firebase にログインする */
export async function signInWithManamed(idToken: string, nonce: string): Promise<User> {
  const [auth, { OAuthProvider, signInWithCredential }] = await Promise.all([
    getAuthInstance(),
    import('firebase/auth')
  ])
  const provider = new OAuthProvider(oidcEnv(location.hostname).providerId)
  const result = await signInWithCredential(auth, provider.credential({ idToken, rawNonce: nonce }))
  _setFlag(true)
  return result.user
}

/** テスト系だけの匿名ログイン(auth/testLogin.ts。本番では匿名ログインが無効なので断られる) */
export async function signInForTesting(): Promise<User> {
  const [auth, { signInAnonymously }] = await Promise.all([
    getAuthInstance(),
    import('firebase/auth')
  ])
  const result = await signInAnonymously(auth)
  _setFlag(true)
  return result.user
}

/** いまのユーザー(Auth が状態を読み終えてから返す) */
export async function currentUser(): Promise<User | null> {
  const auth = await getAuthInstance()
  await auth.authStateReady()
  return auth.currentUser
}

export async function signOutUser(): Promise<void> {
  const [auth, { signOut }] = await Promise.all([getAuthInstance(), import('firebase/auth')])
  await signOut(auth)
  _setFlag(false)
  const { clearProfileCache } = await import('@/gamification/cache')
  clearProfileCache()
}
