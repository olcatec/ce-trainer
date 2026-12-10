/**
 * Firebase のアプリと App Check を 1 回だけ作る(Firestore とログインで共有する)。使うときに初めて読む。
 * 手元で試すとき: localStorage の cet:appcheck-debug に App Check のデバッグ トークンを入れる(docs/operations/firebase.md)
 */
import type { FirebaseApp } from 'firebase/app'
import { firebaseEnv } from './config'

declare global {
  // App Check のデバッグ トークン(Firebase の SDK が読む)
  var FIREBASE_APPCHECK_DEBUG_TOKEN: string | boolean | undefined
}

let _app: Promise<FirebaseApp> | null = null

async function _init(): Promise<FirebaseApp> {
  const [{ initializeApp }, appCheck] = await Promise.all([
    import('firebase/app'),
    import('firebase/app-check')
  ])
  const env = firebaseEnv(location.hostname)
  const debugToken = _storage('cet:appcheck-debug')
  if (debugToken) self.FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken
  const app = initializeApp(env.config)
  appCheck.initializeAppCheck(app, {
    provider: new appCheck.ReCaptchaEnterpriseProvider(env.recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true
  })
  return app
}

function _storage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function getFirebaseApp(): Promise<FirebaseApp> {
  _app ??= _init().catch((error: unknown) => {
    _app = null
    throw error
  })
  return _app
}
