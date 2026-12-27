import type { PlayResult } from '@/gamification/profileTypes'
import {
  itemOutcomes,
  scoreItem,
  scoreResult,
  type ScoreResult,
  type SimGamification
} from '@/gamification/types'
import { CLEANING_LEVELS, DEVICES, type Device } from '@/sim/cleaning/devices'
import { recordCollection } from '@/sim/cleaning/collection'

export interface Metrics {
  device: Device
  unit?: number
  faceMask?: number
  total: number
  remaining: number
  priority: number
  elapsedMs: number
}
export function coverage({ total, remaining }: Pick<Metrics, 'total' | 'remaining'>) {
  return total ? Math.floor(((total - remaining) * 1000) / total) : 0
}
/** 作業時間と独立に、このプレイ中に仕上げた連続台数を求める。 */
export function nextCombo(previous: number, metrics: Metrics) {
  return coverage(metrics) >= 950 && metrics.priority === 0 ? previous + 1 : 0
}
export function wideBonus(combo: number) {
  return combo > 0 && combo % 3 === 0
}

export function normalResult(
  m: Metrics,
  score: ScoreResult,
  combo: number,
  cartDay?: number
): PlayResult {
  return {
    sim: 'cleaning',
    caseId: m.device,
    mode: 'random',
    points: score.points,
    stars: score.stars,
    items: itemOutcomes(score.items),
    metrics: {
      combo,
      elapsedMs: m.elapsedMs,
      rate: coverage(m),
      ...(m.faceMask !== undefined ? { faceMask: m.faceMask } : {}),
      ...(cartDay ? { cartDay } : {})
    }
  }
}

const _labels = ['95%以上拭いた', '重点箇所を完了', '対象をすべて拭いた'] as const
const _keys = ['areas', 'priority', 'complete']
export const cleaningGamification: SimGamification<Metrics> = {
  sim: 'cleaning',
  label: '機器清拭マスター',
  // 第11版。通常は指定した面のセルだけを分母にする。
  scoringVersion: 11,
  starLabels: [..._labels],
  hashtag: '機器清拭マスター',
  casePath: () => '/cleaning/',
  categories: [{ id: 'devices', label: '機器清拭' }],
  cases: () => Promise.resolve(DEVICES.map(id => ({ id, category: 'devices', problem: 'none' }))),
  badges: [],
  itemLabel: key => _labels[_keys.indexOf(key)] ?? null,
  updateCounters: recordCollection,
  score(input) {
    const rate = coverage(input)
    const stars: [boolean, boolean, boolean] = [rate >= 950, input.priority === 0, rate === 1000]
    return scoreResult(
      _labels.map((label, i) =>
        scoreItem({
          key: _keys[i]!,
          group: 'actions',
          max: 10,
          label,
          ok: stars[i]!
        })
      ),
      stars,
      CLEANING_LEVELS[input.device]
    )
  }
}
