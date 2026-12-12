/**
 * ビルドのときに、心カテの症例の一覧と中身を読む(Astro のページだけが使う)。
 * 「症例を選ぶ」の一覧には内容を出す(2026-12-11 オーナー決定)。ランダムのときは終わるまで出さない
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readScenarioIndex } from './buildIndex'
import type { ScenarioEntry } from './scenarioIndex'
import { parseCathCase, type CathCaseDoc } from '@/sim/cath/quiz/caseDoc'

export interface CathCaseSummary {
  entry: ScenarioEntry
  doc: CathCaseDoc
}

export function readCathCases(): CathCaseSummary[] {
  return readScenarioIndex('cath').map(entry => ({
    entry,
    doc: parseCathCase(readFileSync(join(process.cwd(), 'public', 'scenarios', entry.path), 'utf8'))
  }))
}
