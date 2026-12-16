/**
 * 呼吸器の波形の目盛りの範囲(純粋な関数)。いま描いている 1 周の値が収まる、切りのよい範囲を選ぶ
 * (多くの機種が自動で目盛りを合わせる。範囲の候補は独自)。小さくするのは 1 周ぶん収まってから(ちらつかせない)
 */

export interface WaveScale {
  low: number
  high: number
  /** 目盛りの線を引く値(0 の線は別に引く) */
  ticks: number[]
}

const _PAW = [20, 30, 40, 50, 60, 80]
const _FLOW = [30, 60, 90, 120, 180]
const _VOL = [300, 500, 800, 1000, 1500, 2000]

function _pick(candidates: number[], need: number): number {
  return candidates.find(value => value >= need) ?? candidates[candidates.length - 1]!
}

/** 1 周の最小・最大(描いていない点 NaN は飛ばす) */
export function extentOf(values: Float32Array): { min: number; max: number } {
  let min = 0
  let max = 0
  for (const value of values) {
    if (Number.isNaN(value)) continue
    if (value < min) min = value
    if (value > max) max = value
  }
  return { min, max }
}

/** チャンネル(0 気道内圧・1 流量・2 換気量)の範囲 */
export function waveScale(channel: 0 | 1 | 2, min: number, max: number): WaveScale {
  if (channel === 1) {
    const high = _pick(_FLOW, Math.max(Math.abs(min), Math.abs(max)) * 1.1)
    return { low: -high, high, ticks: [high / 2, -high / 2] }
  }
  if (channel === 0) {
    const high = _pick(_PAW, max * 1.1)
    return { low: min < -3 ? -10 : -5, high, ticks: [high / 2] }
  }
  const high = _pick(_VOL, max * 1.1)
  return { low: -high / 10, high, ticks: [high / 2] }
}

/** 0 の線の y(帯の中。上が 0) */
export function zeroY(scale: WaveScale, height: number): number {
  return height * (scale.high / (scale.high - scale.low))
}
