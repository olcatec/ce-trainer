/**
 * ログインした人の練習の記録(Firestore の users/{uid}/attempts)。本人だけが読み書き・削除できる(firestore.rules)。
 * 残すのは結果の概要だけ(診断・操作の記録は残さない。症例は番号)。書くのは gamification/profileStore.ts の recordResult
 */

import type { SimulatorId } from '@/simulators'

/**
 * 出題の仕方: ランダム・症例を選ぶ・心カテクイック判定(2026-12-17。記録は心カテマスターと共通)。
 * 増やすときは firestore.rules の attempts と surveys の mode の一覧にも足し、ルールを先に配る
 */
export type PlayMode = 'random' | 'pick' | 'quick'

export interface AttemptSummary {
  sim: SimulatorId
  scenarioId: string
  mode: PlayMode
  /** 結果の行のうち、良かった数と判定した数 */
  ok: number
  total: number
  /** ここからはペースメーカーだけ(ほかのシミュレータは points・items に入れる) */
  rhythmCorrect?: number
  rhythmTotal?: number
  thresholdA?: string | null
  thresholdV?: string
  pauseOk?: boolean
  durationS: number
  /** 項目ごとの点の合計・星(0〜3)・項目ごとの ○/×(対象外は残さない)・採点の版。この版より古い記録には無い */
  points?: number
  stars?: number
  items?: Record<string, boolean>
  scoringVersion?: number
  /** この回で増えた XP(プロフィールと一緒に記録したときだけ) */
  xp?: number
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

/** 記録をすべて消す(本人の操作)。レベル・バッジなどのプロフィールも消す */
export async function deleteAllAttempts(uid: string): Promise<number> {
  const [{ firestore, ref }, store, cache] = await Promise.all([
    _collection(uid),
    import('@/gamification/profileStore'),
    import('@/gamification/cache')
  ])
  const snapshot = await firestore.getDocs(ref)
  await Promise.all(snapshot.docs.map(doc => firestore.deleteDoc(doc.ref)))
  await store.deleteProfile(uid)
  cache.clearProfileCache()
  return snapshot.size
}
