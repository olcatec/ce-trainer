/**
 * 結果の画面の波形の図(純粋な関数)。始めたとき・終えたとき・模範の操作の後を同じ目盛りで並べ、
 * 違いが目盛りの違いに見えないようにする。目盛りの候補は呼吸器の画面と同じ(waveScale)
 */
import { waveScale, type WaveScale } from '@/sim/ventilator/screen/waveScale'
import type { WaveSnapshot } from '@/sim/ventilator/waveCapture'

export interface ResultWaves {
  start: WaveSnapshot | null
  end: WaveSnapshot | null
  /** 模範の操作の後。作っている間は loading、無い・作れなければ none */
  model: WaveSnapshot | 'loading' | 'none'
  /** 基礎の課題の問いの番号(0 から)→ 答えたときの波形 */
  questions: Record<number, WaveSnapshot>
}

export type Lane = 'paw' | 'flow' | 'vol'
export const LANES: { lane: Lane; channel: 0 | 1 | 2; label: string; unit: string }[] = [
  { lane: 'paw', channel: 0, label: 'Paw', unit: 'cmH2O' },
  { lane: 'flow', channel: 1, label: 'Flow', unit: 'L/min' },
  { lane: 'vol', channel: 2, label: 'Vol', unit: 'mL' }
]

/** 並べる写しのすべてが収まる、帯ごとの目盛り */
export function sharedScales(snapshots: WaveSnapshot[]): Record<Lane, WaveScale> {
  const scale = (lane: Lane, channel: 0 | 1 | 2) => {
    let min = 0
    let max = 0
    for (const snapshot of snapshots) {
      for (const value of snapshot[lane]) {
        if (value < min) min = value
        if (value > max) max = value
      }
    }
    return waveScale(channel, min, max)
  }
  return { paw: scale('paw', 0), flow: scale('flow', 1), vol: scale('vol', 2) }
}

/**
 * 帯の SVG の折れ線(points 属性)。横は窓の長さ windowMs を width に、縦は目盛りを height に合わせる。
 * 点が多ければ、横 1 画素に最小・最大の 2 点だけ残す(尖りを落とさずに軽くする)
 */
export function polyline(
  values: number[],
  intervalMs: number,
  windowMs: number,
  scale: WaveScale,
  width: number,
  height: number
): string {
  const y = (value: number) => {
    const clamped = Math.min(scale.high, Math.max(scale.low, value))
    return ((scale.high - clamped) / (scale.high - scale.low)) * height
  }
  const x = (index: number) => (index * intervalMs * width) / windowMs
  const points: string[] = []
  let column = -1
  let lo = 0
  let hi = 0
  let loAt = 0
  let hiAt = 0
  const flush = () => {
    if (column < 0) return
    const [first, second] = loAt <= hiAt ? [lo, hi] : [hi, lo]
    points.push(`${column.toFixed(1)},${y(first).toFixed(1)}`)
    if (second !== first) points.push(`${column.toFixed(1)},${y(second).toFixed(1)}`)
  }
  values.forEach((value, index) => {
    const at = Math.round(x(index))
    if (at !== column) {
      flush()
      column = at
      lo = hi = value
      loAt = hiAt = index
      return
    }
    if (value < lo) {
      lo = value
      loAt = index
    }
    if (value > hi) {
      hi = value
      hiAt = index
    }
  })
  flush()
  return points.join(' ')
}
