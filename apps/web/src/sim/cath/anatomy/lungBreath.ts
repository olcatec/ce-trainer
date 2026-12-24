/**
 * 呼吸で肺(と肺の中の血管)を動かす。横隔膜のドームが d mm 下がると、肺の点は
 * d × (柱の中の高さの割合: 肺の天井 0 〜 肺の下 1)× (心臓の近くでは、心臓の下面の下がりの割合まで小さく)だけ下がる。
 * 肺の天井(肺尖)はほとんど動かず、下ほど大きく動く。心臓の下では、横隔膜は心臓と一緒に動く(心臓は横隔膜の 3 割ほどしか下がらない)。
 * 重みは肺を作り直すときに 1 回だけ求め、コマごとには掛けて足すだけ(スマホでも軽い)
 */
import type { BufferGeometry } from 'three'
import type { Cavity } from '@/sim/cath/anatomy/lungs'
import type { DiaphragmFit } from '@/sim/cath/anatomy/diaphragm'

/** 安静呼吸の吸気量の目安。息止めの漂いでは 0、コアの最大下降 15 mm で 1。 */
export function quietInspiration(diaphragmMm: number): number {
  return Math.min(1, Math.max(0, diaphragmMm / 15))
}

/**
 * 心臓の下面の下がり ÷ 横隔膜のドームの下がり。コアの呼吸の値(motion/field.rs: 横隔膜 15 mm で弁輪が 3.6 mm 下がり、
 * 心尖が尾側へ傾く)で、心臓の下面は 約 4.5 mm 下がる
 */
export const HEART_FLOOR_SHARE = 0.3

/** positions(stride 個ごとに先頭の 3 つが xyz)の点ごとの重み(横隔膜 1 mm あたりの下がり) */
export function breathWeights(
  cavity: Cavity,
  fit: DiaphragmFit,
  positions: ArrayLike<number>,
  stride: number
): Float32Array {
  const { x0, y0, nx, ny, stepMm } = cavity
  const count = Math.floor(positions.length / stride)
  const weights = new Float32Array(count)
  for (let p = 0; p < count; p++) {
    const x = positions[p * stride]!
    const y = positions[p * stride + 1]!
    const z = positions[p * stride + 2]!
    const i = Math.min(nx - 1, Math.max(0, Math.round((x - x0) / stepMm)))
    const j = Math.min(ny - 1, Math.max(0, Math.round((y - y0) / stepMm)))
    const k = j * nx + i
    const top = cavity.top[k]!
    const span = top - fit.bottom[k]!
    const depth = span > 1 ? Math.min(1, Math.max(0, (top - z) / span)) : 0
    weights[p] = depth * (1 - (1 - HEART_FLOOR_SHARE) * fit.nearHeart[k]!)
  }
  return weights
}

/** 点を、横隔膜の下がり d mm のときの位置にして out に書く(z だけ変わる。xyz の後ろはそのまま写す) */
export function breathePoints(
  base: Float32Array,
  weights: Float32Array,
  stride: number,
  diaphragmMm: number,
  out: Float32Array
): void {
  out.set(base)
  for (let p = 0; p < weights.length; p++)
    out[p * stride + 2] = base[p * stride + 2]! - diaphragmMm * weights[p]!
}

/** 呼吸で動かす面か点の並び: 元の位置・重み・書き込む先・書いた後に知らせる処理 */
export interface BreathTarget {
  base: Float32Array
  weights: Float32Array
  stride: number
  out: Float32Array
  apply: () => void
}

/** 面(位置の属性)を動かす。base は元の位置の写し */
export function surfaceTarget(
  geometry: BufferGeometry,
  base: Float32Array,
  weights: Float32Array
): BreathTarget {
  const attribute = geometry.getAttribute('position')
  return {
    base,
    weights,
    stride: 3,
    out: attribute.array as Float32Array,
    apply: () => {
      attribute.needsUpdate = true
    }
  }
}

export function moveTargets(targets: readonly BreathTarget[], diaphragmMm: number): void {
  for (const t of targets) {
    breathePoints(t.base, t.weights, t.stride, diaphragmMm, t.out)
    t.apply()
  }
}
