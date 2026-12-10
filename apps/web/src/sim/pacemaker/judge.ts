/** 生の指標を、シナリオの採点基準に当てて判定する(点数はまだ付けない) */
import type { ChamberMetrics, Metrics } from './types'

export interface Rubric {
  version: number
  /** 答えた閾値と正解の差で、正しいとみなす幅 */
  threshold_tolerance_cv: number
  /** 許す心停止の長さ */
  max_pause_ms: number
  /** 出力 ÷ 閾値(%)の下限と上限 */
  safety_margin_percent: [number, number]
}

/** 1 つの部屋(リード)の判定 */
export interface ChamberJudgment {
  threshold: 'correct' | 'wrong' | 'missing'
  /** 出力 ÷ 閾値(%)。閾値が分からなければ null */
  marginPercent: number | null
  margin: 'ok' | 'low' | 'high' | 'unknown'
}

export interface Judgment {
  /** 心房リードが無ければ null */
  a: ChamberJudgment | null
  v: ChamberJudgment
  pauseOk: boolean
}

function _judgeThreshold(metrics: ChamberMetrics, rubric: Rubric): ChamberJudgment['threshold'] {
  const { reported_threshold_cv: reported, true_threshold_cv: truth } = metrics
  if (reported === null || truth === null) return 'missing'
  return Math.abs(reported - truth) <= rubric.threshold_tolerance_cv ? 'correct' : 'wrong'
}

/** 安全域の基準にする閾値。テストと同じパルス幅なら、テストで測れる値(格子へ切り上げた値)を使う */
function _marginBase(metrics: ChamberMetrics): number {
  const sameWidth = metrics.test_pulse_width_us === metrics.final_pulse_width_us
  return sameWidth && metrics.true_threshold_cv !== null
    ? metrics.true_threshold_cv
    : metrics.final_true_threshold_cv
}

export function judgeChamber(metrics: ChamberMetrics, rubric: Rubric): ChamberJudgment {
  const base = _marginBase(metrics)
  const marginPercent = base > 0 ? Math.floor((metrics.final_amplitude_cv * 100) / base) : null
  const [low, high] = rubric.safety_margin_percent
  const margin =
    marginPercent === null
      ? 'unknown'
      : marginPercent < low
        ? 'low'
        : marginPercent > high
          ? 'high'
          : 'ok'
  return { threshold: _judgeThreshold(metrics, rubric), marginPercent, margin }
}

export function judge(metrics: Metrics, rubric: Rubric): Judgment {
  return {
    a: metrics.a ? judgeChamber(metrics.a, rubric) : null,
    v: judgeChamber(metrics.v, rubric),
    pauseOk: metrics.longest_vv_interval_ms <= rubric.max_pause_ms
  }
}
