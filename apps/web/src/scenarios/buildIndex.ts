/**
 * ビルドのときに、シナリオの一覧(scripts/build-scenarios.mjs が public/scenarios/index.json に書く)を読む。
 * Astro のページ(一覧・症例ごとのページ)だけが使う。ブラウザでは scenarioIndex.ts の loadScenarioIndex。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseScenarioIndex, type ScenarioEntry } from './scenarioIndex'

export function readScenarioIndex(sim: string): ScenarioEntry[] {
  const path = join(process.cwd(), 'public', 'scenarios', 'index.json')
  let data: unknown
  try {
    data = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    throw new Error(`${path} がありません。先に npm run build:scenarios を実行してください`)
  }
  return parseScenarioIndex(data).filter(entry => entry.sim === sim)
}
