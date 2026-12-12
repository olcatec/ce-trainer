/**
 * Firebase のアプリと App Check を 1 回だけ作る(Firestore とログインで共有する)。使うときに初めて読む。
 *
 * アプリと App Check は別々に始める(2026-12-12)。App Check(reCAPTCHA Enterprise)の準備には
 * パソコンで 1 秒強、スマホで 3〜4 秒かかる。Firestore は App Check が必須だが、ログイン(Authentication)は必須にしていない。
 * App Check を始めた後のログインの通信は、トークンが取れるまで待つので、ログインだけのときは App Check を始めない
 * (docs/specs/login.md の「速さ」)。
 * 手元で試すとき: localStorage の cet:appcheck-debug に App Check のデバッグ トークンを入れる(docs/operations/firebase.md)
 */
import type { FirebaseApp } from 'firebase/app'
import type { AppCheck } from 'firebase/app-check'
import { firebaseEnv } from './config'

declare global {
  // App Check のデバッグ トークン(Firebase の SDK が読む)
  var FIREBASE_APPCHECK_DEBUG_TOKEN: string | boolean | undefined
}

let _app: Promise<FirebaseApp> | null = null
let _appCheck: Promise<AppCheck> | null = null

async function _initApp(): Promise<FirebaseApp> {
  const { initializeApp } = await import('firebase/app')
  return initializeApp(firebaseEnv(location.hostname).config)
}

async function _initAppCheck(): Promise<AppCheck> {
  const [app, appCheck] = await Promise.all([getFirebaseApp(), import('firebase/app-check')])
  const debugToken = _storage('cet:appcheck-debug')
  if (debugToken) self.FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken
  return appCheck.initializeAppCheck(app, {
    provider: new appCheck.ReCaptchaEnterpriseProvider(
      firebaseEnv(location.hostname).recaptchaSiteKey
    ),
    isTokenAutoRefreshEnabled: true
  })
}

function _storage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Firebase のアプリ(App Check は始めない。Firestore を使うなら ensureAppCheck も呼ぶ) */
export function getFirebaseApp(): Promise<FirebaseApp> {
  _app ??= _initApp().catch((error: unknown) => {
    _app = null
    throw error
  })
  return _app
}

/** App Check を始める(Firestore を使う前に必ず呼ぶ。firebase/client.ts の getDb が呼ぶ) */
export function ensureAppCheck(): Promise<AppCheck> {
  _appCheck ??= _initAppCheck().catch((error: unknown) => {
    _appCheck = null
    throw error
  })
  return _appCheck
}

/**
 * App Check のトークンを先に取っておく。トークンは IndexedDB に残り(期限まで)、次に開くページは reCAPTCHA を待たずに使える。
 * ログインから戻るページ(pages/auth/callback.astro)で結果を記録するときのために、ログインを促す画面が呼ぶ。失敗しても何もしない
 */
export async function warmAppCheck(): Promise<void> {
  try {
    const [appCheck, { getToken }] = await Promise.all([
      ensureAppCheck(),
      import('firebase/app-check')
    ])
    await getToken(appCheck)
  } catch {
    // 取れなければ、使うときに取る
  }
}
