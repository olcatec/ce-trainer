/**
 * Firebase(App Check つきの Firestore Lite)。使うとき(フォームを開いたとき)に初めて読む。
 * App Check の reCAPTCHA のスクリプトもこのときに読まれる。
 * 手元で試すとき: localStorage の cet:appcheck-debug にデバッグ トークン(Firebase に登録したもの)を入れる
 */
import type { Firestore } from 'firebase/firestore/lite'
import { firebaseEnv } from './config'

declare global {
  // App Check のデバッグ トークン(Firebase の SDK が読む)
  var FIREBASE_APPCHECK_DEBUG_TOKEN: string | boolean | undefined
}

let _db: Promise<Firestore> | null = null

async function _init(): Promise<Firestore> {
  const [{ initializeApp }, appCheck, { getFirestore }] = await Promise.all([
    import('firebase/app'),
    import('firebase/app-check'),
    import('firebase/firestore/lite')
  ])
  const env = firebaseEnv(location.hostname)
  const debugToken = _debugToken()
  if (debugToken) self.FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken
  const app = initializeApp(env.config)
  appCheck.initializeAppCheck(app, {
    provider: new appCheck.ReCaptchaEnterpriseProvider(env.recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true
  })
  return getFirestore(app)
}

function _debugToken(): string | null {
  try {
    return localStorage.getItem('cet:appcheck-debug')
  } catch {
    return null
  }
}

/** Firestore を返す(初めて呼んだときに SDK と App Check を読み込む) */
export function getDb(): Promise<Firestore> {
  _db ??= _init().catch((error: unknown) => {
    _db = null
    throw error
  })
  return _db
}
