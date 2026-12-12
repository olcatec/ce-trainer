/** Firestore Lite(App Check つき。ログインしていれば、その人として書く)。使うときに初めて読む */
import type { Firestore } from 'firebase/firestore/lite'
import { ensureAppCheck, getFirebaseApp } from './app'

let _db: Promise<Firestore> | null = null

async function _init(): Promise<Firestore> {
  // Firestore は App Check が必須。App Check を始めてから Firestore を作る(トークンは通信のたびに SDK が付ける)
  const [app, { getFirestore }] = await Promise.all([
    getFirebaseApp(),
    import('firebase/firestore/lite'),
    ensureAppCheck()
  ])
  return getFirestore(app)
}

/** Firestore を返す(初めて呼んだときに SDK と App Check を読み込む) */
export function getDb(): Promise<Firestore> {
  _db ??= _init().catch((error: unknown) => {
    _db = null
    throw error
  })
  return _db
}

/**
 * この後すぐ Firestore を使うページが、SDK と App Check(reCAPTCHA)の準備を先に始めておく。
 * ログインの状態を確かめる間に並べて進めるため。失敗しても何もしない(使うときにもう一度試す)
 */
export function preloadDb(): void {
  void getDb().catch(() => {})
}
