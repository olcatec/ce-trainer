/** Firestore Lite(App Check つき。ログインしていれば、その人として書く)。使うときに初めて読む */
import type { Firestore } from 'firebase/firestore/lite'
import { getFirebaseApp } from './app'

let _db: Promise<Firestore> | null = null

async function _init(): Promise<Firestore> {
  const [app, { getFirestore }] = await Promise.all([
    getFirebaseApp(),
    import('firebase/firestore/lite')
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
