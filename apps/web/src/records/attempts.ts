/**
 * ログインした人の練習の記録(Firestore の users/{uid}/attempts)。本人だけが読み書き・削除できる(firestore.rules)。
 * 残すのは結果の概要だけ(診断・操作の記録は残さない。症例は番号)
 */
import pkg from '../../package.json'

export interface AttemptSummary {
  sim: 'pacemaker'
  scenarioId: string
  mode: 'random' | 'pick'
  /** 結果の行のうち、良かった数と判定した数 */
  ok: number
  total: number
  rhythmCorrect: number
  rhythmTotal: number
  thresholdA: string | null
  thresholdV: string
  pauseOk: boolean
  durationS: number
  /** 項目ごとの点の合計・星(0〜3)・項目ごとの ○/×(対象外は残さない)・採点の版。この版より古い記録には無い */
  points?: number
  stars?: number
  items?: Record<string, boolean>
  scoringVersion?: number
}

export interface Attempt extends AttemptSummary {
  id: string
  createdAt: Date | null
}

const _LIST_LIMIT = 200

async function _collection(uid: string) {
  const [{ getDb }, firestore] = await Promise.all([
    import('@/firebase/client'),
    import('firebase/firestore/lite')
  ])
  const db = await getDb()
  return { firestore, ref: firestore.collection(db, 'users', uid, 'attempts') }
}

export async function saveAttempt(uid: string, summary: AttemptSummary): Promise<void> {
  const { firestore, ref } = await _collection(uid)
  await firestore.addDoc(ref, {
    ...summary,
    appVersion: pkg.version,
    createdAt: firestore.serverTimestamp()
  })
}

/** 新しい順に返す */
export async function listAttempts(uid: string): Promise<Attempt[]> {
  const { firestore, ref } = await _collection(uid)
  const snapshot = await firestore.getDocs(
    firestore.query(ref, firestore.orderBy('createdAt', 'desc'), firestore.limit(_LIST_LIMIT))
  )
  return snapshot.docs.map(doc => {
    const data = doc.data() as AttemptSummary & { createdAt?: { toDate(): Date } }
    return { ...data, id: doc.id, createdAt: data.createdAt?.toDate() ?? null }
  })
}

/** 記録をすべて消す(本人の操作) */
export async function deleteAllAttempts(uid: string): Promise<number> {
  const { firestore, ref } = await _collection(uid)
  const snapshot = await firestore.getDocs(ref)
  await Promise.all(snapshot.docs.map(doc => firestore.deleteDoc(doc.ref)))
  return snapshot.size
}
