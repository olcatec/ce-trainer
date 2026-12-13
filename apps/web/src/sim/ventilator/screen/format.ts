/**
 * 呼吸器の画面と仮のモニターに出す値の書き方。値はコアのもの(画面で計算しない)を、実機と同じ刻みにするだけ。
 * 圧は整数の cmH2O(基礎の課題の正解と同じ刻み。docs/specs/ventilator-screen.md「基礎の課題の問いと測定値の表示」)
 */
import type { MessageKey } from '@/i18n'
import type { View } from '../types'

const _NONE = '--'

/** 0.01 cmH2O → 整数の cmH2O */
export function cmH2O(ccm: number | null | undefined): string {
  return ccm === null || ccm === undefined ? _NONE : String(Math.round(ccm / 100))
}

/** mL/min → L/min(小数 1 桁) */
export function litersPerMin(mlpm: number | null | undefined): string {
  return mlpm === null || mlpm === undefined ? _NONE : (mlpm / 1000).toFixed(1)
}

function _int(value: number | null | undefined): string {
  return value === null || value === undefined ? _NONE : String(Math.round(value))
}

/** 呼吸器の画面の測定値の欄の名前と単位(並びは手順 3 で決め直す) */
export const NUMERIC_LABELS: ReadonlyArray<readonly [string, string]> = [
  ['Ppeak', 'cmH2O'],
  ['Pmean', 'cmH2O'],
  ['PEEP', 'cmH2O'],
  ['VTe', 'mL'],
  ['MVe', 'L/min'],
  ['fTotal', '/min'],
  ['Flow', 'L/min']
]

/** 測定値の欄の値(NUMERIC_LABELS と同じ並び) */
export function ventNumerics(view: View): string[] {
  const breath = view.last_breath
  return [
    cmH2O(breath?.peak_ccm),
    cmH2O(breath?.mean_ccm),
    cmH2O(breath?.peep_ccm),
    _int(breath?.vte_ml),
    litersPerMin(view.trend?.minute_volume_mlpm),
    _int(view.trend?.rate_total_bpm),
    _int(view.settings_flow_lpm)
  ]
}

/** 確定した設定の 1 行(仮の操作パネル) */
export function settingsLine(view: View): string {
  const s = view.settings
  return `${s.mode}   VT ${s.vt_ml}   f ${s.rate_bpm}   Ti ${(s.ti_ms / 1000).toFixed(1)}   PEEP ${cmH2O(s.peep_ccm)}   FiO2 ${s.fio2_pct}`
}

/** アラームの種類(コアの AlarmKind)→ 呼吸器の画面の文 */
export const ALARM_LABEL: Record<string, MessageKey> = {
  paw_high: '気道内圧 上限',
  paw_low: '気道内圧 下限',
  mv_high: '分時換気量 上限',
  mv_low: '分時換気量 下限',
  apnea: '無呼吸',
  spo2_low: 'SpO2 下限',
  vt_high: '1 回換気量 上限',
  vt_low: '1 回換気量 下限',
  rate_high: '呼吸回数 上限',
  etco2_high: 'EtCO2 上限',
  etco2_low: 'EtCO2 下限'
}

/** 秒 → m:ss(ゲームの帯の経過時間) */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
