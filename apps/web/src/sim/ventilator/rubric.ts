/**
 * 症例の採点の基準(rubric)と、目標と指標の対応(docs/models/ventilator.md「rubric の形」「rubric の目標と指標の対応」)。
 * 対応の表 RUBRIC_TARGETS は crates/sim-ventilator/tests/scenarios.rs の同じ名前の表の写し。
 * ずれはテスト(__tests__/rubricTable.test.ts)が Rust のソースを読んで比べて見つける
 */
import type { Metrics } from './types'

/** 目標の形: 範囲 [下限, 上限]・上限だけ・下限だけ */
export type TargetBound = 'range' | 'max' | 'min'

/**
 * 目標の値。範囲は [下限, 上限](両端を含む。片側は null)、上限・下限は 1 つの数。
 * null は不正な形(長さが 2 でない・数でも null でもない値がある・数でも配列でもない)。満たさない目標として残す
 */
export type TargetValue = number | [number | null, number | null] | null

export interface VentRubric {
  version: number
  targets: Record<string, TargetValue>
  required_actions: string[]
  /** 採点だけに使う(終える時刻は自由。2026-12-14 オーナー決定) */
  time_limit_ms: number | null
}

/** (目標の名前, 指標のパス, 形)。Rust の RUBRIC_TARGETS と同じ並び */
export const RUBRIC_TARGETS: readonly (readonly [string, string, TargetBound])[] = [
  ['vt_per_pbw_dmlpkg', 'protection.last.vt_per_pbw_dmlpkg', 'range'],
  ['total_peep_ccm', 'protection.last.total_peep_ccm', 'range'],
  ['ph_milli', 'gas.settled_ph_milli', 'range'],
  ['paco2_dmmhg', 'gas.settled_paco2_dmmhg', 'range'],
  ['pao2_dmmhg', 'gas.last_pao2_dmmhg', 'range'],
  ['spo2_permil', 'gas.settled_spo2_permil', 'range'],
  ['aprv_release_end_pct', 'aprv_release_end_pct', 'range'],
  ['plateau_max_ccm', 'protection.last.plateau_ccm', 'max'],
  ['driving_max_ccm', 'protection.last.driving_ccm', 'max'],
  ['intrinsic_peep_max_ccm', 'protection.last.intrinsic_peep_ccm', 'max'],
  ['peak_max_ccm', 'protection.last.peak_ccm', 'max'],
  ['fio2_max_pct', 'gas.last_fio2_pct', 'max'],
  ['map_min_mmhg', 'gas.last_map_mmhg', 'min'],
  ['sync_index_max_permil', 'sync.last_index_permil', 'max'],
  ['nppv_patient_leak_max_mlpm', 'nppv_patient_leak_mlpm', 'max'],
  ['rsbi_max', 'rsbi', 'max']
]

const _record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const _numOrNull = (value: unknown): number | null => (typeof value === 'number' ? value : null)

/** 指標をドットでたどって数を取る(無い・数でなければ null) */
export function metricNumber(metrics: Metrics, path: string): number | null {
  let node: unknown = metrics
  for (const part of path.split('.')) node = _record(node)[part]
  return _numOrNull(node)
}

/** 目標を満たすか。指標が無いときは満たさない(Rust の rubric_misses と同じ) */
export function targetMet(bound: TargetBound, target: TargetValue, actual: number | null): boolean {
  if (actual === null || target === null) return false
  if (bound === 'range') {
    if (!Array.isArray(target)) return false
    const [low, high] = target
    return (low === null || actual >= low) && (high === null || actual <= high)
  }
  if (typeof target !== 'number') return false
  return bound === 'max' ? actual <= target : actual >= target
}

const _numberOrNullItem = (value: unknown): value is number | null =>
  value === null || typeof value === 'number'

/** 目標の値を読む。不正な形は null(Rust の check_rubric と同じく、捨てずに満たさない目標にする) */
function _target(value: unknown): TargetValue {
  if (typeof value === 'number') return value
  if (Array.isArray(value) && value.length === 2 && value.every(_numberOrNullItem)) {
    const [low, high] = value as [number | null, number | null]
    return [low, high]
  }
  return null
}

/** シナリオの rubric を読む(無ければ空の基準) */
export function parseRubric(value: unknown): VentRubric {
  const rubric = _record(value)
  const targets: Record<string, TargetValue> = {}
  for (const [name, raw] of Object.entries(_record(rubric.targets))) targets[name] = _target(raw)
  const actions = Array.isArray(rubric.required_actions) ? rubric.required_actions : []
  return {
    version: _numOrNull(rubric.version) ?? 1,
    targets,
    required_actions: actions.filter((item): item is string => typeof item === 'string'),
    time_limit_ms: _numOrNull(rubric.time_limit_ms)
  }
}
