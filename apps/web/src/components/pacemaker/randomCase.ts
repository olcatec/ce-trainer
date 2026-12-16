import type { ScenarioEntry } from '@/scenarios/scenarioIndex'

/**
 * ランダムに 1 つ選ぶ。accept があれば、その範囲(難易度など)から選ぶ。範囲に 1 つも無ければ全体から選ぶ。
 * 2 つ以上あれば、直前の症例(previousId)は避ける
 */
export function pickRandomEntry(
  entries: ScenarioEntry[],
  previousId = '',
  accept: (entry: ScenarioEntry) => boolean = () => true
): ScenarioEntry | null {
  const inRange = entries.filter(accept)
  const candidates = inRange.length > 0 ? inRange : entries
  const pool =
    candidates.length > 1 ? candidates.filter(entry => entry.id !== previousId) : candidates
  if (pool.length === 0) return null
  const [value] = crypto.getRandomValues(new Uint32Array(1))
  return pool[(value ?? 0) % pool.length] ?? null
}
