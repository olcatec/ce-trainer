/**
 * コアの値を共通の生体情報モニタ(sim/shared/monitor)の形に詰め替える橋渡し
 * (docs/specs/ventilator-screen.md「生体情報モニタは共通の部品」)。値はコアのものをそのまま使う。
 * モニタのアラームは骨組みではまだ出さない(手順 2 の残り。鳴らす条件は呼び出す側=ここで決める)
 */
import type { MonitorFrame } from '@/sim/shared/monitor'
import type { View } from './types'

/** 1 cmH2O = 0.7356 mmHg(食道内圧から動脈圧の呼吸の揺れを作る) */
export const MMHG_PER_CMH2O = 0.7356

export function monitorFrameOf(view: View): MonitorFrame {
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

/** フレームの波形から 1 チャンネルを取り出す(1 点につき channels 個の値) */
export function channelOf(samples: Float32Array, channels: number, channel: number): Float32Array {
  const out = new Float32Array(Math.floor(samples.length / channels))
  for (let i = 0; i < out.length; i++) out[i] = samples[i * channels + channel]!
  return out
}
