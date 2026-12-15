/**
 * 設定とアラームの上下限の項目の名前・表示の単位・値の書き方。範囲・刻み・単位はコアの settings_spec() のものを使い、
 * ここではコアの整数の単位(0.01 cmH2O・ms・mL/min など)を、画面の単位(cmH2O・s・L/min)に直して書くだけ
 */
import type { MessageKey, Translate } from '@/i18n'
import type { FieldSpec, VentMode } from '../types'

/** 項目の名前(圧規定の吸気圧と PS は PEEP からの高さなので、基準を名前に書く。docs/models/ventilator.md「モード」) */
const _FIELD_LABEL: Record<string, MessageKey> = {
  mode: 'モード',
  vt_ml: '1 回換気量',
  rate_bpm: '呼吸回数',
  ti_ms: '吸気時間',
  pause_ms: '吸気ポーズ',
  flow_shape: '流量の形',
  peep_ccm: 'PEEP',
  pinsp_ccm: '吸気圧(PEEP 上)',
  ps_ccm: 'PS(PEEP 上)',
  fio2_pct: '酸素濃度',
  rise_ms: '立ち上がり',
  psv_cycle_pct: '終了基準',
  trigger_type: 'トリガー',
  flow_trigger_mlpm: '流量トリガー',
  pressure_trigger_ccm: '圧トリガー',
  apnea_ms: '無呼吸時間',
  aprv_high_ccm: '高圧',
  aprv_low_ccm: '低圧',
  aprv_high_ms: '高圧の時間',
  aprv_low_ms: '低圧の時間',
  nppv_type: 'NPPV の型',
  mask_type: 'マスク',
  ipap_ccm: 'IPAP',
  epap_ccm: 'EPAP',
  nppv_rate_bpm: '呼吸回数',
  nppv_ti_ms: '吸気時間',
  nppv_max_ti_ms: '最大吸気時間',
  nppv_rise_ms: '立ち上がり',
  atc_pct: 'ATC',
  paw_high_ccm: '気道内圧 上限',
  paw_low_ccm: '気道内圧 下限',
  mv_high_mlpm: '分時換気量 上限',
  mv_low_mlpm: '分時換気量 下限',
  vt_high_ml: '1 回換気量 上限',
  vt_low_ml: '1 回換気量 下限',
  rate_high_bpm: '呼吸回数 上限',
  etco2_high_dmmhg: 'EtCO2 上限',
  etco2_low_dmmhg: 'EtCO2 下限',
  spo2_low_permil: 'SpO2 下限',
  hr_high_bpm: 'HR 上限',
  hr_low_bpm: 'HR 下限',
  abp_high_mmhg: 'ART 上限',
  abp_low_mmhg: 'ART 下限'
}

/** 選ぶ項目の値の名前 */
const _OPTION_LABEL: Record<string, MessageKey> = {
  square: '矩形',
  decelerating: '漸減',
  flow: '流量',
  pressure: '圧',
  oronasal: '口鼻',
  nasal: '鼻',
  full_face: '顔全体'
}

/** モードの名前(略号は多くの機種で通じる一般の呼び方。翻訳しない) */
export const MODE_NAME: Record<VentMode, string> = {
  VCV: 'VCV',
  PCV: 'PCV',
  PRVC: 'PRVC',
  PSV: 'PSV/CPAP',
  SIMV_VC: 'SIMV-VC',
  SIMV_PC: 'SIMV-PC',
  APRV: 'APRV',
  NPPV: 'NPPV'
}

const _NPPV_TYPE: Record<string, string> = { S: 'S', ST: 'S/T', CPAP: 'CPAP' }

/** コアの単位 → 画面の単位と割る数 */
const _UNIT: Record<string, readonly [string, number]> = {
  '0.01 cmH2O': ['cmH2O', 100],
  ms: ['s', 1000],
  'mL/min': ['L/min', 1000],
  '0.1 mmHg': ['mmHg', 10],
  '0.1 %': ['%', 10]
}

export function fieldLabel(field: string, t: Translate, nppvType?: string): string {
  if (field === 'epap_ccm' && nppvType === 'CPAP') return 'CPAP'
  const key = _FIELD_LABEL[field]
  return key ? t(key) : field
}

export function optionLabel(field: string, option: string, t: Translate): string {
  if (field === 'mode') return MODE_NAME[option as VentMode] ?? option
  if (field === 'nppv_type') return _NPPV_TYPE[option] ?? option
  const key = _OPTION_LABEL[option]
  return key ? t(key) : option
}

/** 画面の単位と、コアの値を割る数 */
export function displayUnit(spec: FieldSpec): { unit: string; divisor: number } {
  if (spec.kind === 'choice') return { unit: '', divisor: 1 }
  const [unit, divisor] = _UNIT[spec.unit] ?? [spec.unit, 1]
  return { unit, divisor }
}

/** 刻みを画面の単位で書くのに要る小数の桁 */
export function fieldDecimals(spec: FieldSpec): number {
  if (spec.kind === 'choice') return 0
  const { divisor } = displayUnit(spec)
  for (let digits = 0; digits < 3; digits++) {
    const scaled = (spec.step / divisor) * 10 ** digits
    if (Math.abs(scaled - Math.round(scaled)) < 1e-9) return digits
  }
  return 3
}

/** 値を画面の単位で書く(単位は付けない)。アラームの下限の 0 は「切」 */
export function formatField(spec: FieldSpec, value: number | string, t: Translate): string {
  if (spec.kind === 'choice') return optionLabel(spec.field, String(value), t)
  if (typeof value !== 'number') return String(value)
  if (spec.zero_off && value === 0) return t('切')
  return (value / displayUnit(spec).divisor).toFixed(fieldDecimals(spec))
}

/** 刻みに合わせ、範囲に収める */
export function snapToStep(spec: Extract<FieldSpec, { kind: 'number' }>, value: number): number {
  const steps = Math.round((value - spec.min) / spec.step)
  return Math.min(spec.max, Math.max(spec.min, spec.min + steps * spec.step))
}
