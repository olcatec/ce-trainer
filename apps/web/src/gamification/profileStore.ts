/**
 * 結果の記録とプロフィール(users/{uid}・users/{uid}/sims/{sim})の更新を、1 つのトランザクションで行う。
 * プロフィールを書けなかったとき(ルールが古い・回線)は、結果の記録だけを残す
 */
import { packCleaning, unpackCleaning } from '@/sim/cleaning/profile'
import pkg from '../../package.json'
import type { AttemptSummary } from '@/records/attempts'
import { writeProfileCache } from './cache'
import { dailyCaseId, jstDay } from './day'
import type { CaseInfo, PlayResult, SimProfile, UserProfile } from './profileTypes'
import {
  applyResult,
  emptySim,
  emptyUser,
  normalizeSim,
  normalizeUser,
  type ProgressOutcome
} from './progress'
import { registeredSims, simGamification } from './registry'
import type { SimId } from './types'

async function _firestore() {
  const [{ getDb }, firestore] = await Promise.all([
    import('@/firebase/client'),
    import('firebase/firestore/lite')
  ])
  return { db: await getDb(), firestore }
}

export function toPlayResult(summary: AttemptSummary): PlayResult {
  return {
    sim: summary.sim,
    caseId: summary.scenarioId,
    mode: summary.mode,
    points: summary.points ?? 0,
    stars: summary.stars ?? 0,
    items: summary.items ?? {}
  }
}

/** 今日の症例(症例の一覧を読めなければ null) */
export async function todaysCase(
  sim: SimId,
  now = new Date()
): Promise<{ id: string | null; cases: CaseInfo[] }> {
  const cases =
    (await simGamification(sim)
      ?.cases()
      .catch(() => [])) ?? []
  return {
    id: dailyCaseId(
      sim,
      jstDay(now),
      cases.map(item => item.id)
    ),
    cases
  }
}

/** 結果を記録してプロフィールを進める。プロフィールを書けなければ結果だけを残して null */
export async function recordResult(
  uid: string,
  input: AttemptSummary & Pick<PlayResult, 'metrics'>,
  now = new Date()
): Promise<ProgressOutcome | null> {
  const { metrics, ...summary } = input
  const gamification = simGamification(summary.sim)
  const { db, firestore } = await _firestore()
  const attempts = firestore.collection(db, 'users', uid, 'attempts')
  const attempt = (xp: number | null) => ({
    ...summary,
    ...(xp === null ? {} : { xp }),
    appVersion: pkg.version,
    createdAt: firestore.serverTimestamp()
  })
  if (!gamification) {
    await firestore.addDoc(attempts, attempt(null))
    return null
  }
  const daily = await todaysCase(summary.sim, now)
  const userRef = firestore.doc(db, 'users', uid)
  const simRef = firestore.doc(db, 'users', uid, 'sims', summary.sim)
  try {
    const outcome = await firestore.runTransaction(db, async transaction => {
      const [user, sim] = await Promise.all([transaction.get(userRef), transaction.get(simRef)])
      const result = applyResult(
        {
          user: user.exists() ? normalizeUser(user.data()) : emptyUser(),
          simProfile: sim.exists()
            ? normalizeSim(
                summary.sim === 'cleaning' ? unpackCleaning(sim.data()) : sim.data(),
                gamification.scoringVersion
              )
            : emptySim(gamification.scoringVersion)
        },
        { ...toPlayResult(summary), metrics },
        { now, dailyCaseId: daily.id, cases: daily.cases, gamification }
      )
      transaction.set(firestore.doc(attempts), attempt(result.xp.total))
      transaction.set(userRef, { ...result.user, updatedAt: firestore.serverTimestamp() })
      transaction.set(simRef, {
        ...(summary.sim === 'cleaning' ? packCleaning(result.simProfile) : result.simProfile),
        updatedAt: firestore.serverTimestamp()
      })
      return result
    })
    writeProfileCache(uid, outcome.user, { [summary.sim]: outcome.simProfile })
    return outcome
  } catch (error) {
    // ルールに断られたとき(プロフィールのルールが古いなど)だけ、結果だけを残す。
    // 回線の切れなどでは、書けたかどうか分からないので二重に残さず、失敗として返す
    const code = (error as { code?: string } | null)?.code ?? ''
    if (!['permission-denied', 'failed-precondition', 'invalid-argument'].includes(code))
      throw error
    await firestore.addDoc(attempts, attempt(null))
    return null
  }
}

/** プロフィールを読む(記録のページ)。無ければ空。読んだら要約を書き直す */
export async function loadProfile(
  uid: string
): Promise<{ user: UserProfile; sims: Record<string, SimProfile> }> {
  const { db, firestore } = await _firestore()
  const sims = registeredSims()
  const [user, ...simDocs] = await Promise.all([
    firestore.getDoc(firestore.doc(db, 'users', uid)),
    ...sims.map(sim => firestore.getDoc(firestore.doc(db, 'users', uid, 'sims', sim)))
  ])
  const profile = {
    user: user.exists() ? normalizeUser(user.data()) : emptyUser(),
    sims: Object.fromEntries(
      sims.map((sim, index) => {
        const version = simGamification(sim)?.scoringVersion ?? 1
        const doc = simDocs[index]!
        return [
          sim,
          doc.exists()
            ? normalizeSim(sim === 'cleaning' ? unpackCleaning(doc.data()) : doc.data(), version)
            : emptySim(version)
        ]
      })
    )
  }
  writeProfileCache(uid, profile.user, profile.sims)
  return profile
}

/** プロフィールを消す(記録をすべて消すとき) */
export async function deleteProfile(uid: string): Promise<void> {
  const { db, firestore } = await _firestore()
  await Promise.all([
    firestore.deleteDoc(firestore.doc(db, 'users', uid)),
    ...registeredSims().map(sim =>
      firestore.deleteDoc(firestore.doc(db, 'users', uid, 'sims', sim))
    )
  ])
}
