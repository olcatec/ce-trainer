/** 生の指標を、シナリオの採点基準に当てて判定する(点数はまだ付けない) */
import type { ChamberMetrics, Metrics, Rhythm } from './metrics'

/**
 * 出力が 2.5 V・0.4 ms 以下なら、安全域が上限を超えていても「高すぎる」としない(2026-12-11 オーナー指示)。
 * 2.5 V より下げても電池の持ちはほとんど変わらないので、実際は 2.5 V ほどで止めることが多い。
 * パルス幅を広げていれば、電圧が低くても出すエネルギーは大きいので、この扱いにしない
 */
export const HIGH_MARGIN_OK_MAX_CV = 250
export const HIGH_MARGIN_OK_MAX_PW_US = 400

export interface Rubric {
  version: number
  /** 保存した閾値と正解の差で、正しいとみなす幅 */
  threshold_tolerance_cv: number
  /** 許す心停止の長さ */
  max_pause_ms: number
  /** 出力 ÷ 閾値(%)の下限と上限 */
  safety_margin_percent: [number, number]
  /** 波高 ÷ 感度(%)の下限。書いていなければ 200 */
  sensing_margin_percent?: number
  /** 閾値の正否を採点するか。書いていなければ採点する */
  score_threshold?: boolean
}

/** 波高テストをした部屋の、感度の判定 */
export interface SensingJudgment {
  /** 測った波高(µV)。自己の拍が出なければ null */
  measuredUv: number | null
  /** リードの波高 ÷ 最終の感度(%) */
  marginPercent: number
  ok: boolean
}

/** 1 つの部屋(リード)の判定 */
export interface ChamberJudgment {
  /** skipped: この症例では閾値を正しく測れないので採点しない */
  threshold: 'correct' | 'wrong' | 'missing' | 'skipped'
  /** 出力 ÷ 閾値(%)。閾値が分からなければ null */
  marginPercent: number | null
  margin: 'ok' | 'low' | 'high' | 'unknown'
  /** 波高テストをしていなければ null */
  sensing: SensingJudgment | null
}

/** 所見の問い。結果の画面はこの順に並べる */
export const RHYTHM_KEYS = ['sinus', 'av_conduction', 'intrinsic_ventricular', 'problem'] as const

export interface RhythmJudgment {
  /** 問いごとの正否。記録していなければ null */
  items: Record<(typeof RHYTHM_KEYS)[number], boolean> | null
  correct: number
}

export interface Judgment {
  /** 心房リードが無ければ null */
  a: ChamberJudgment | null
  v: ChamberJudgment
  pauseOk: boolean
  rhythm: RhythmJudgment
}

function _judgeThreshold(metrics: ChamberMetrics, rubric: Rubric): ChamberJudgment['threshold'] {
  if (rubric.score_threshold === false) return 'skipped'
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

function _judgeSensing(metrics: ChamberMetrics, rubric: Rubric): SensingJudgment | null {
  if (metrics.sensing_tests_run === 0 || metrics.final_sensitivity_uv <= 0) return null
  const marginPercent = Math.floor((metrics.true_wave_uv * 100) / metrics.final_sensitivity_uv)
  return {
    measuredUv: metrics.measured_sensing_uv,
    marginPercent,
    ok: marginPercent >= (rubric.sensing_margin_percent ?? 200)
  }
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
        : marginPercent > high &&
            !(
              metrics.final_amplitude_cv <= HIGH_MARGIN_OK_MAX_CV &&
              metrics.final_pulse_width_us <= HIGH_MARGIN_OK_MAX_PW_US
            )
          ? 'high'
          : 'ok'
  return {
    threshold: _judgeThreshold(metrics, rubric),
    marginPercent,
    margin,
    sensing: _judgeSensing(metrics, rubric)
  }
}

export function judgeRhythm(reported: Rhythm | null, truth: Rhythm): RhythmJudgment {
  if (!reported) return { items: null, correct: 0 }
  const items = {
    sinus: reported.sinus === truth.sinus,
    av_conduction: reported.av_conduction === truth.av_conduction,
    intrinsic_ventricular: reported.intrinsic_ventricular === truth.intrinsic_ventricular,
    problem: reported.problem === truth.problem
  }
  return { items, correct: Object.values(items).filter(Boolean).length }
}

export function judge(metrics: Metrics, rubric: Rubric): Judgment {
  return {
    a: metrics.a ? judgeChamber(metrics.a, rubric) : null,
    v: judgeChamber(metrics.v, rubric),
    pauseOk: metrics.longest_vv_interval_ms <= rubric.max_pause_ms,
    rhythm: judgeRhythm(metrics.reported_rhythm, metrics.true_rhythm)
  }
}
