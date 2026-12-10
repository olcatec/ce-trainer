import type { ScenarioEntry } from '@/scenarios/scenarioIndex'

/** ランダムに 1 つ選ぶ。2 つ以上あれば、直前の症例(previousId)は避ける */
export function pickRandomEntry(entries: ScenarioEntry[], previousId = ''): ScenarioEntry | null {
  const pool = entries.length > 1 ? entries.filter(entry => entry.id !== previousId) : entries
  if (pool.length === 0) return null
  const [value] = crypto.getRandomValues(new Uint32Array(1))
  return pool[(value ?? 0) % pool.length] ?? null
}
