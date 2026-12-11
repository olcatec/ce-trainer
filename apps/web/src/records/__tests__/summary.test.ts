import { describe, expect, it } from 'vitest'
import type { Attempt } from '../attempts'
import { summarizeByCase } from '../summary'

const _attempt = (scenarioId: string, ok: number, total: number): Attempt => ({
  id: `${scenarioId}-${ok}`,
  sim: 'pacemaker',
  scenarioId,
  mode: 'pick',
  ok,
  total,
  rhythmCorrect: 0,
  rhythmTotal: 4,
  thresholdA: null,
  thresholdV: 'correct',
  pauseOk: true,
  durationS: 60,
  createdAt: null
})

describe('summarizeByCase', () => {
  it('症例ごとに回数・最高・前回(先頭)をまとめる', () => {
    const result = summarizeByCase([
      _attempt('pm-002', 3, 5),
      _attempt('pm-001', 2, 5),
      _attempt('pm-002', 5, 5)
    ])
    expect(result).toEqual([
      { scenarioId: 'pm-002', count: 2, best: '5 / 5', last: '3 / 5' },
      { scenarioId: 'pm-001', count: 1, best: '2 / 5', last: '2 / 5' }
    ])
  })
})
