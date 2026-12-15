/**
 * コア(crates/sim-ventilator)と受け渡す形。骨組みで使う項目だけを型にし、ほかは unknown のまま通す
 * (docs/models/ventilator.md「コアの口」「画面の口」)。単位はコアの整数の単位(名前の末尾)のまま。
 */

import type { QuestionView } from './questionTypes'

export type VentMode = 'VCV' | 'PCV' | 'PRVC' | 'PSV' | 'SIMV_VC' | 'SIMV_PC' | 'APRV' | 'NPPV'

/** 点検できる箇所(コアの `Site`) */
export type Site =
  | 'insp_limb'
  | 'exp_limb'
  | 'water_trap'
  | 'humidifier'
  | 'exp_filter'
  | 'y_piece'
  | 'cuff_pilot'
  | 'tube_depth'
  | 'mask'
  | 'gas_supply'

/** 確定した設定(骨組みで出す項目。ほかの項目も入っている) */
export interface VentSettings {
  mode: VentMode
  vt_ml: number
  rate_bpm: number
  ti_ms: number
  peep_ccm: number
  pinsp_ccm: number
  ps_ccm: number
  fio2_pct: number
  [field: string]: unknown
}

/** 1 呼吸の測定値 */
export interface BreathMeasure {
  peak_ccm: number
  mean_ccm: number
  peep_ccm: number
  vti_ml: number
  vte_ml: number
  pplat_ccm: number | null
  [field: string]: unknown
}

export interface Trend {
  minute_volume_mlpm: number
  rate_total_bpm: number
  rate_spont_bpm: number
  rsbi: number | null
}

export interface MonitorValues {
  spo2_permil: number
  map_mmhg: number
  sbp_mmhg: number
  dbp_mmhg: number
  hr_bpm: number
}

export interface AlarmStatus {
  alarm: string
  priority: 'high' | 'medium' | 'low'
}

/** 進んでいる機器の外の操作(結果が出る刻み `done_tick` まで早送りする) */
export interface BedsideProgress {
  action: Record<string, unknown>
  started_tick: number
  done_tick: number
}

/** 記録の由来(症例に書かれた前の結果・プレイ中に採った/撮った結果) */
export type RecordSource = 'history' | 'play'

/** 記録に並べる、その時の主な設定(コアの `RecordSettings`。人工呼吸器につながっていなければ mode が null) */
export interface RecordSettings {
  mode: VentMode | null
  vt_ml: number | null
  pinsp_ccm: number | null
  ps_ccm: number | null
  rate_bpm: number | null
  peep_ccm: number | null
  aprv_high_ccm?: number
  aprv_low_ccm?: number
  ipap_ccm?: number
  epap_ccm?: number
}

export interface BloodGasRecord {
  at_min: number
  tick: number | null
  source: RecordSource
  ph_milli: number
  paco2_dmmhg: number
  pao2_dmmhg: number
  hco3_dmmol: number
  be_dmmol: number
  sao2_permil: number
  fio2_pct: number
  pf_ratio: number
  settings: RecordSettings
}

export interface XraySummary {
  index: number
  at_min: number
  tick: number | null
  source: RecordSource
}

/** 画面に出す状態(コアの `View`) */
export interface View {
  tick: number
  finished: boolean
  phase: 'insp' | 'exp'
  settings: VentSettings
  alarm_limits: Record<string, number>
  pbw_g: number
  last_breath: BreathMeasure | null
  trend: Trend | null
  backup: boolean
  alarms: string[]
  alarm_status: AlarmStatus[]
  silence_left_ms: number | null
  maneuver: string | null
  settings_flow_lpm: number | null
  /** PRVC の調整圧(0.01 cmH2O。PEEP からの高さ)。PRVC でなければ・試しの呼吸の間は null */
  regulated_ccm?: number | null
  /** 電源の状態(ac・battery・off)とバッテリーの残り(ms)。送っている酸素濃度(%) */
  power?: 'ac' | 'battery' | 'off'
  battery_left_ms?: number | null
  fio2_delivered_pct?: number
  inspect_sites: Site[]
  visible: { water: { site: Site; level: 'low' | 'high' }[]; disconnected: Site[] }
  bedside: BedsideProgress | null
  bedside_results: Record<string, unknown>[]
  o2_boost_left_ms: number | null
  etco2_dmmhg: number | null
  monitor: MonitorValues | null
  patient: Record<string, unknown> | null
  blood_gases: BloodGasRecord[]
  chest_xrays: XraySummary[]
  abg_done_tick: number | null
  xray_done_tick: number | null
  questions: QuestionView[]
  [field: string]: unknown
}

/** 操作(コアの `Command`。`type` で分ける。中身はコアが検査する) */
export type Command =
  | ({ type: 'set_settings' } & Partial<Record<string, string | number>>)
  | ({ type: 'set_alarm_limits' } & Partial<Record<string, number>>)
  | { type: 'insp_hold' | 'exp_hold'; pressed: boolean }
  | { type: 'measure_p01' | 'silence_alarm' | 'draw_abg' | 'xray' | 'finish' }
  | { type: 'o2_boost'; on: boolean }
  | { type: 'inspect' | 'fix'; site: Site }
  | { type: 'ask_question'; index: number }
  | { type: 'answer_question'; index: number; choice?: string | string[] }
  | { type: 'answer_findings'; location: string; problems: string[]; asynchrony: string[] }

/** コアが出す出来事(種類ごとの中身は使うときに確かめる) */
export interface SimEvent {
  type: string
  tick?: number
  [field: string]: unknown
}

export interface StepResult {
  tick: number
  events: SimEvent[]
  /** `sample_interval_ms` ごとに 1 点、1 点につき `channels` 個の値 */
  samples: Float32Array
}

/** 生の指標(採点の judge.ts が必要な所を確かめながら読む) */
export type Metrics = Record<string, unknown>

/** リプレイ(コアの `ReplayCore`。中身は見ずに受け渡す) */
export type ReplayCore = Record<string, unknown>

export interface ReplayOutcome {
  metrics: Metrics
  state_hash: string
  checkpoints_match: boolean
}

/** 設定の項目の決まり(`settings_spec()`) */
export type FieldSpec =
  | {
      kind: 'number'
      field: string
      unit: string
      min: number
      max: number
      step: number
      zero_off?: boolean
    }
  | { kind: 'choice'; field: string; options: string[] }

export interface SettingsSpec {
  modes: { mode: VentMode; fields: FieldSpec[] }[]
  alarm_limits: FieldSpec[]
}
