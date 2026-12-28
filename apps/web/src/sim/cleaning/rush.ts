import { computed, ref, shallowRef, type Ref } from 'vue'
import type { Round } from '@/sim/cleaning/events'
import type { Tip } from '@/sim/cleaning/tips'
import { coverage, type Metrics } from '@/sim/cleaning/gamification'

import { RUSH_MS, RUSH_VERSION, rushPoints } from '@/sim/cleaning/rushScore'
export { RUSH_MS, RUSH_VERSION, rushPoints }
type RushRow = Metrics & { tip?: Tip }
export interface RushReport {
  durationMs: typeof RUSH_MS
  version: number
  rows: RushRow[]
  points: number
  completed: number
  best: number
}
export function rushRecap(report: RushReport, at: number) {
  return {
    at,
    version: report.version,
    count: report.completed,
    perfect: report.completed,
    combo: 0,
    ms: report.durationMs,
    rate: coverage(report.rows.at(-1)!)
  } as const
}
/** 全面清拭の台数や最短タイムに混ぜない。 */
export function useRush(current: Ref<Round | undefined>, rate: Ref<number>, started = ref(false)) {
  const active = computed(() => current.value?.kind === 'rush')
  const results = shallowRef<RushReport>()
  const previous = shallowRef<Metrics>()
  const tenths = ref(RUSH_MS / 100)
  const running = computed(
    () => active.value && tenths.value > 0 && (started.value || !!current.value?.step)
  )
  const points = computed(() => rushPoints(current.value?.step ?? 0, rate.value))
  let remaining = RUSH_MS
  let rows: RushRow[] = []
  function reset() {
    remaining = RUSH_MS
    tenths.value = remaining / 100
    previous.value = undefined
    rows = []
  }
  // 1台目は最初のひと拭きで開始。2台目以降の操作待ちも計時する。
  function tick(ms: number, wiped: boolean) {
    if (!active.value || remaining === 0 || (!wiped && !current.value?.step)) return false
    remaining = Math.max(0, remaining - ms)
    tenths.value = Math.ceil(remaining / 100)
    return remaining === 0
  }
  function complete(metrics: RushRow) {
    rows.push(metrics)
    previous.value = metrics
  }
  function end(metrics: RushRow, savedBest = 0) {
    const completed = rows.length
    const score = rushPoints(completed, coverage(metrics))
    const best = Math.max(savedBest, results.value?.best ?? 0, score)
    results.value = {
      durationMs: RUSH_MS,
      version: RUSH_VERSION,
      rows: [...rows, metrics],
      completed,
      points: score,
      best
    }
    return results.value
  }
  return {
    active,
    running,
    results,
    previous,
    completed: (device: Metrics['device']) => rows.some(row => row.device === device),
    tenths,
    points,
    tick,
    reset,
    complete,
    end,
    canLookAhead: computed(() => running.value && tenths.value > 80),
    remainingMs: () => remaining
  }
}
