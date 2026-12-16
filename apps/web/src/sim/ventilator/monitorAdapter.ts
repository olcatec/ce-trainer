/**
 * コアの値を共通の生体情報モニタ(sim/shared/monitor)の形に詰め替える橋渡し
 * (docs/specs/ventilator-screen.md「生体情報モニタは共通の部品」)。値はコアのものをそのまま使う。
 * アラーム: コアの alarm_status のうちモニタの項目(SpO2 下限・EtCO2・HR・動脈圧(収縮期)の上限と下限)を MonitorAlarm にする。
 * HR・動脈圧の上下限は 2026-12-15 にコアへ移した(それまでは画面の既定で判定していた)。呼吸器のアラームはモニタに出さない
 */
import { t as defaultT, type MessageKey, type Translate } from '@/i18n'
import {
  type MonitorAlarm,
  type MonitorAlarmPriority,
  type MonitorFrame,
  type MonitorLimits,
  type MonitorNumericKey
} from '@/sim/shared/monitor'
import type { View } from './types'

/** 1 cmH2O = 0.7356 mmHg(食道内圧から動脈圧の呼吸の揺れを作る) */
export const MMHG_PER_CMH2O = 0.7356

const _PRIORITY: Record<string, MonitorAlarmPriority> = {
  high: 'crisis',
  medium: 'warning',
  low: 'advisory'
}

/** コアの値(数値だけ。アラームは monitorAlarmsOf) */
function _numbers(view: View): MonitorFrame {
  const frame: MonitorFrame = { alarms: [] }
  const m = view.monitor
  if (m) {
    frame.hr = m.hr_bpm
    frame.spo2 = Math.round(m.spo2_permil / 10)
    frame.abp = { sys: m.sbp_mmhg, dia: m.dbp_mmhg, mean: m.map_mmhg }
  }
  if (view.etco2_dmmhg !== null) frame.etco2 = Math.round(view.etco2_dmmhg / 10)
  // 呼吸器が止まると(停電でバッテリー切れ)呼吸器の回数は止まった値のままなので、送気の無い 0 を出す
  if (view.power === 'off') frame.rr = 0
  else if (view.trend) frame.rr = view.trend.rate_total_bpm
  return frame
}

/** モニタに出す上下限: コアのアラームの上下限(下限の 0 は「鳴らない」なので出さない。決まる前の項目は出さない) */
export function monitorLimitsOf(view: Pick<View, 'alarm_limits'>): MonitorLimits {
  const l = view.alarm_limits
  const limits: MonitorLimits = {}
  const pair = (highField: string | null, lowField: string | null, scale: number) => {
    const high = highField === null ? undefined : l[highField]
    const low = lowField === null ? undefined : l[lowField]
    const range: { low?: number; high?: number } = {}
    if (high !== undefined) range.high = high / scale
    if (low !== undefined && low > 0) range.low = low / scale
    return range.high !== undefined || range.low !== undefined ? range : null
  }
  const hr = pair('hr_high_bpm', 'hr_low_bpm', 1)
  if (hr) limits.hr = hr
  const abp = pair('abp_high_mmhg', 'abp_low_mmhg', 1)
  if (abp) limits.abp = abp
  const spo2 = pair(null, 'spo2_low_permil', 10)
  if (spo2) limits.spo2 = spo2
  const etco2 = pair('etco2_high_dmmhg', 'etco2_low_dmmhg', 10)
  if (etco2) limits.etco2 = etco2
  return limits
}

/** コアのモニタの項目のアラーム → 上の帯の文と、知らせる数値の窓 */
const _MONITOR_ALARM: Record<string, { message: MessageKey; key: MonitorNumericKey }> = {
  spo2_low: { message: 'SpO2 下限', key: 'spo2' },
  etco2_high: { message: 'EtCO2 上限', key: 'etco2' },
  etco2_low: { message: 'EtCO2 下限', key: 'etco2' },
  hr_high: { message: 'HR 上限', key: 'hr' },
  hr_low: { message: 'HR 下限', key: 'hr' },
  abp_high: { message: 'ART 上限', key: 'abp' },
  abp_low: { message: 'ART 下限', key: 'abp' }
}

/** モニタのアラーム(コアの並び = 優先度の高い順) */
export function monitorAlarmsOf(view: View, t: Translate = defaultT): MonitorAlarm[] {
  const alarms: MonitorAlarm[] = []
  for (const status of view.alarm_status) {
    const entry = _MONITOR_ALARM[status.alarm]
    if (!entry) continue
    alarms.push({
      message: t(entry.message),
      priority: _PRIORITY[status.priority] ?? 'warning',
      key: entry.key
    })
  }
  return alarms
}

export function monitorFrameOf(view: View, t: Translate = defaultT): MonitorFrame {
  const frame = _numbers(view)
  frame.alarms = monitorAlarmsOf(view, t)
  return frame
}

/** フレームの波形から 1 チャンネルを取り出す(1 点につき channels 個の値) */
export function channelOf(samples: Float32Array, channels: number, channel: number): Float32Array {
  const out = new Float32Array(Math.floor(samples.length / channels))
  for (let i = 0; i < out.length; i++) out[i] = samples[i * channels + channel]!
  return out
}
