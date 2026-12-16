/**
 * 結果の目標の行を帯の棒(GaugeBar)にする(純粋な関数)。目標の範囲を真ん中に置き、外側に「低い」「高い」の帯を付ける。
 * GaugeBar は 0 から始まる目盛りなので、値はすべて origin を引いて渡す
 */
import type { GaugeSegment } from '@/components/pacemaker/result/GaugeBar.vue'
import type { TargetValue } from '@/sim/ventilator/rubric'

export interface TargetGauge {
  max: number
  segments: GaugeSegment[]
  value: number | null
}

export interface GaugeLabels {
  low: string
  ok: string
  high: string
}

/** 目標の下限・上限(片方は null)。形が違えば null */
export function targetBounds(
  name: string,
  target: TargetValue,
  bound: 'min' | 'max' | 'range' | null
): [number | null, number | null] | null {
  if (target === null) return null
  if (!Array.isArray(target)) return bound === 'min' ? [target, null] : [null, target]
  const [low, high] = target
  // SpO2 100 % は上限なし(結果の文と同じく「以上」で見せる)
  if (name === 'spo2_permil' && high !== null && high >= 1000) return [low, null]
  if (low === null && high === null) return null
  return [low, high]
}

export function targetGauge(
  bounds: [number | null, number | null],
  actual: number | null,
  labels: GaugeLabels
): TargetGauge {
  const [low, high] = bounds
  const known = [low, high, actual].filter((value): value is number => value !== null)
  const lo = Math.min(...known)
  const hi = Math.max(...known)
  // 目標の幅(片側だけなら値との差か、境の 2 割)を基に、両側に余白を取る
  const width =
    low !== null && high !== null
      ? high - low
      : Math.max(hi - lo, Math.abs(low ?? high ?? 0) * 0.2, 1)
  const origin = lo - width * 0.6
  const end = hi + width * 0.6
  const shift = (value: number) => value - origin
  const segments: GaugeSegment[] = []
  if (low !== null) segments.push({ to: shift(low), label: labels.low, tone: 'warn' })
  segments.push({
    to: high !== null ? shift(high) : shift(end),
    label: labels.ok,
    tone: 'ok'
  })
  if (high !== null) segments.push({ to: shift(end), label: labels.high, tone: 'warn' })
  return { max: shift(end), segments, value: actual === null ? null : shift(actual) }
}
