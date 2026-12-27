import { restore } from '@/sim/cleaning/collection'
import { collectRush, rushAwards } from '@/sim/cleaning/rushCollection'
import type { Device } from '@/sim/cleaning/devices'
import type { RUSH_MS } from '@/sim/cleaning/rush'
import { getDb } from '@/firebase/client'
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore/lite'
import { normalizeSim } from '@/gamification/progress'
import { cleaningGamification } from '@/sim/cleaning/gamification'
import { packCleaning, unpackCleaning } from '@/sim/cleaning/profile'
import { bestKey, bestRate, withRecap, type Recap } from '@/sim/cleaning/recaps'

/** 図鑑の更新と競合したら再読込。通常の試行、XP、連続日数は増やさない。 */
export async function saveRush(
  uid: string,
  recap: Recap & { ms: typeof RUSH_MS },
  devices: readonly Device[]
) {
  const db = await getDb()
  const ref = doc(db, 'users', uid, 'sims', 'cleaning')
  return runTransaction(db, async tx => {
    const doc = await tx.get(ref)
    const profile = normalizeSim(unpackCleaning(doc.data()), cleaningGamification.scoringVersion)
    const best = Math.max(
      bestRate(profile.counters, recap.version),
      recap.count * 1000 + recap.rate
    )
    // 旧版のプレイ数・星と、別タブで確定した登録を含めて新規判定する。
    const before = restore(profile.counters, profile.cases)
    const book = collectRush(before, devices)
    profile.counters = withRecap({ ...profile.counters, ...book }, 'rush', recap)
    profile.counters[bestKey(recap.version)] = best
    tx.set(ref, { ...packCleaning(profile), updatedAt: serverTimestamp() })
    return { counters: profile.counters, book, awards: rushAwards(before, book, devices) }
  })
}
