/**
 * 呼吸器の画面に出す値の書き方。値はコアのもの(画面で計算しない)を、実機と同じ刻みにするだけ。
 * 圧は整数の cmH2O(基礎の課題の正解と同じ刻み。docs/specs/ventilator-screen.md「基礎の課題の問いと測定値の表示」)
 */
import type { MessageKey } from '@/i18n'

const _NONE = '--'

/** 0.01 cmH2O → 整数の cmH2O */
export function cmH2O(ccm: number | null | undefined): string {
  return ccm === null || ccm === undefined ? _NONE : String(Math.round(ccm / 100))
}

/** mL/min → L/min(小数 1 桁) */
export function litersPerMin(mlpm: number | null | undefined): string {
  return mlpm === null || mlpm === undefined ? _NONE : (mlpm / 1000).toFixed(1)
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
  etco2_low: 'EtCO2 下限',
  hr_high: 'HR 上限',
  hr_low: 'HR 下限',
  abp_high: 'ART 上限',
  abp_low: 'ART 下限',
  regulation_limited: '調整圧の上限',
  o2_supply_low: '酸素の供給圧 低下',
  power_battery: '電源断(バッテリー駆動)',
  battery_low: 'バッテリー残量 低下'
}

/** 秒 → m:ss(ゲームの帯の経過時間) */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
