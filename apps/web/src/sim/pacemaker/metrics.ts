/** コアが出す指標・リプレイと、自己調律の所見の型 */
import type { Mode } from './modes'
import type { Command } from './types'

/** 自己調律の所見(コアの findings.rs と同じ形) */
export interface Rhythm {
  sinus: 'normal' | 'bradycardia'
  av_conduction: 'intact' | 'blocked'
  /** 刺激をやめたときに、自己の心室の拍が出るか */
  intrinsic_ventricular: 'present' | 'absent'
}

/** 1 つの部屋(リード)の指標 */
export interface ChamberMetrics {
  tests_run: number
  reported_threshold_cv: number | null
  true_threshold_cv: number | null
  test_pulse_width_us: number | null
  loss_of_capture_paces: number
  final_amplitude_cv: number
  final_pulse_width_us: number
  final_true_threshold_cv: number
  sensing_tests_run: number
  /** 波高テストで測った波高。自己の拍が出なければ null */
  measured_sensing_uv: number | null
  true_wave_uv: number
  final_sensitivity_uv: number
}

/** 採点の材料になる生の指標 */
export interface Metrics {
  /** 心房リードが無ければ null */
  a: ChamberMetrics | null
  v: ChamberMetrics
  test_duration_ms: number
  longest_vv_interval_ms: number
  final_mode: Mode
  reported_rhythm: Rhythm | null
  true_rhythm: Rhythm
}

export interface ReplayCore {
  seed: string
  commands: { tick: number; cmd: Command }[]
  end_tick: number
  checkpoints: { tick: number; state_hash: string }[]
}

export interface ReplayOutcome {
  metrics: Metrics
  state_hash: string
  checkpoints_match: boolean
}
