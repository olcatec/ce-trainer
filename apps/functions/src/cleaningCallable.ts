import { readFileSync } from 'node:fs'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { standings } from './cleaningStandings.js'
import { handleRank, type Verify } from './cleaningRank.js'

// 認証時に Functions SDK が作る名前付きアプリとは別に、Firestore 用の既定アプリを用意する。
const _app = initializeApp()

async function _engine(): Promise<{ verify: Verify; version: number }> {
  const entry = new URL('./rankEngine.mjs', import.meta.url)
  const engine = await import(entry.href)
  if (!engine.initialize) throw new HttpsError('unavailable', 'engine')
  engine.initialize(readFileSync(new URL('./rank.wasm', import.meta.url)))
  return { verify: engine.replay, version: engine.RUSH_VERSION }
}
let _verifier: ReturnType<typeof _engine> | undefined
export const cleaningrank = onCall<unknown>(
  {
    region: 'asia-northeast1',
    enforceAppCheck: true,
    timeoutSeconds: 30,
    memory: '256MiB',
    maxInstances: 5
  },
  async ({ auth, data, rawRequest }) => {
    if (!auth || auth.token.firebase.sign_in_provider !== 'oidc.manamed')
      throw new HttpsError('unauthenticated', 'MANAMED ID')
    if (rawRequest.rawBody.length > 512 * 1024) throw new HttpsError('invalid-argument', 'size')
    const db = getFirestore(_app)
    const action = data && typeof data === 'object' && 'action' in data ? data.action : undefined
    // 参加設定には採点用の Wasm は必要ない。
    if (action !== 'joinResult' && action !== 'finish' && action !== 'board')
      return handleRank(db, auth.uid, data, () => undefined)
    const { verify, version } = await (_verifier ??= _engine())
    if (action === 'board') return standings(db, auth.uid, data, version)
    return handleRank(db, auth.uid, data, verify)
  }
)
