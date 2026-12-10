import type { Attempt } from './attempts'

export interface CaseSummary {
  scenarioId: string
  count: number
  /** 最高の結果(良かった数 / 判定した数) */
  best: string
  /** いちばん新しい回の結果 */
  last: string
}

const _score = (attempt: Attempt) => (attempt.total > 0 ? attempt.ok / attempt.total : 0)
const _text = (attempt: Attempt) => `${attempt.ok} / ${attempt.total}`

/** 新しい順の記録を、症例ごとにまとめる(最近に練習した症例が先) */
export function summarizeByCase(attempts: readonly Attempt[]): CaseSummary[] {
  const groups = new Map<string, Attempt[]>()
  for (const attempt of attempts) {
    const list = groups.get(attempt.scenarioId) ?? []
    list.push(attempt)
    groups.set(attempt.scenarioId, list)
  }
  return [...groups.entries()].map(([scenarioId, list]) => {
    const best = list.reduce((a, b) => (_score(b) > _score(a) ? b : a))
    return { scenarioId, count: list.length, best: _text(best), last: _text(list[0]!) }
  })
}
