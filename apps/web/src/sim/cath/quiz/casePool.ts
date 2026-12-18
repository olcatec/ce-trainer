import { pickRandomEntry } from '@/components/pacemaker/randomCase'
import { withinRange, type Difficulty } from '@/gamification/difficulty'
import { difficultyOf } from '@/scenarios/caseDifficulty'
import type { ScenarioEntry } from '@/scenarios/scenarioIndex'

/** ページを開いている間は出題範囲を一巡するまで繰り返さない。開始した時点で数える。 */
export function createCathPool() {
  const _seen = new Set<string>()
  function pick(entries: ScenarioEntry[], range: Difficulty, previous: string) {
    const pool = entries.filter(entry => withinRange(difficultyOf('cath', entry.id), range))
    if (pool.every(entry => _seen.has(entry.id))) _seen.clear()
    return pickRandomEntry(
      pool.filter(entry => !_seen.has(entry.id)),
      previous
    )
  }
  return { pick, started: (id: string) => _seen.add(id), reset: () => _seen.clear() }
}
