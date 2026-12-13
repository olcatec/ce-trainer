/**
 * コアの値を共通の生体情報モニタ(sim/shared/monitor)の形に詰め替える橋渡し
 * (docs/specs/ventilator-screen.md「生体情報モニタは共通の部品」)。値はコアのものをそのまま使う。
 * アラーム: コアの alarm_status のうちモニタの項目(SpO2 下限・EtCO2 上限と下限)と、コアに無い HR・動脈圧の上下限
 * (画面で決めた既定の値を evaluateLimits で判定)を MonitorAlarm にする。呼吸器のアラームはモニタに出さない
 */
import { t as defaultT, type Translate } from '@/i18n'
import {
  evaluateLimits,
  type MonitorAlarm,
  type MonitorAlarmPriority,
  type MonitorFrame,
  type MonitorLimits
} from '@/sim/shared/monitor'
import type { View } from './types'

/** 1 cmH2O = 0.7356 mmHg(食道内圧から動脈圧の呼吸の揺れを作る) */
export const MMHG_PER_CMH2O = 0.7356

/**
 * HR・動脈圧(収縮期)の上下限【独自】。コアにアラームが無いので画面で決める。成人の ICU のモニタで
 * よく使われる幅の内側にした仮の値で、症例の判定・採点には使わない
 */
export const MONITOR_DEFAULT_LIMITS = {
  hr: { low: 50, high: 120 },
  abp: { low: 90, high: 160 }
} as const satisfies MonitorLimits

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
  if (view.trend) frame.rr = view.trend.rate_total_bpm
  return frame
}

/** モニタに出す上下限: SpO2・EtCO2 はコアのアラームの上下限、HR・動脈圧は画面の既定(下限の 0 は「鳴らない」なので出さない) */
export function monitorLimitsOf(view: Pick<View, 'alarm_limits'>): MonitorLimits {
  const l = view.alarm_limits
  const limits: MonitorLimits = {
    hr: { ...MONITOR_DEFAULT_LIMITS.hr },
    abp: { ...MONITOR_DEFAULT_LIMITS.abp }
  }
  const spo2 = l['spo2_low_permil']
  if (spo2 !== undefined && spo2 > 0) limits.spo2 = { low: spo2 / 10 }
  const high = l['etco2_high_dmmhg']
  const low = l['etco2_low_dmmhg']
  const etco2: { low?: number; high?: number } = {}
  if (high !== undefined) etco2.high = high / 10
  if (low !== undefined && low > 0) etco2.low = low / 10
  if (etco2.high !== undefined || etco2.low !== undefined) limits.etco2 = etco2
  return limits
}

/** モニタのアラーム: コアのモニタの項目のアラーム → HR・動脈圧の上下限の順 */
export function monitorAlarmsOf(view: View, t: Translate = defaultT): MonitorAlarm[] {
  const alarms: MonitorAlarm[] = []
  for (const status of view.alarm_status) {
    const priority = _PRIORITY[status.priority] ?? 'warning'
    if (status.alarm === 'spo2_low') {
      alarms.push({ message: t('SpO2 下限'), priority, key: 'spo2' })
    } else if (status.alarm === 'etco2_high' || status.alarm === 'etco2_low') {
      const message = status.alarm === 'etco2_high' ? t('EtCO2 上限') : t('EtCO2 下限')
      alarms.push({ message, priority, key: 'etco2' })
    }
  }
  for (const violation of evaluateLimits(_numbers(view), MONITOR_DEFAULT_LIMITS)) {
    const high = violation.bound === 'high'
    const message =
      violation.key === 'hr' ? t(high ? 'HR 上限' : 'HR 下限') : t(high ? 'ART 上限' : 'ART 下限')
    alarms.push({ message, priority: 'warning', key: violation.key })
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
