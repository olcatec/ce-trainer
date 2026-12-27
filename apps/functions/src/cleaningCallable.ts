import { readFileSync } from 'node:fs'
import { initializeApp, getApps } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { standings } from './cleaningStandings.js'
import { handleRank, type Verify } from './cleaningRank.js'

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
    if (!getApps().length) initializeApp()
    const leave = !!data && typeof data === 'object' && 'action' in data && data.action === 'leave'
    const db = getFirestore()
    if (leave) return handleRank(db, auth.uid, data, () => undefined)
    const { verify, version } = await (_verifier ??= _engine())
    if (data && typeof data === 'object' && 'action' in data && data.action === 'board')
      return standings(db, auth.uid, data, version)
    return handleRank(db, auth.uid, data, verify)
  }
)
