/** 静脈と右心房の造影。心筋を通る時間の分布と、各経路での到達の遅れを重ねる。 */
import { MathUtils, type Scene } from 'three'
import type { CoronaryVeins } from '@/sim/cath/coronaryCore'
import type { HeartMotion } from '@/sim/cath/core'
import { INLET_STEP_MS, LOOP_SECONDS, type ContrastSources } from '@/sim/cath/spike/testTree'
import { prepareVenousReturn, type VenousReturn } from '@/sim/cath/spike/venousReturn'
import { POINT_STRIDE, VesselLayer } from '@/sim/cath/xray/vesselLayer'

/** 冠動脈の入口から静脈の始まりまでの平均の時間(ms) */
export const MYOCARDIAL_TRANSIT_MS = 2200
/** その時間のばらつき(標準偏差・ms) */
export const MYOCARDIAL_SPREAD_MS = 900

/** 入口の濃さ inlet(stepMs ごと)を、心筋を通る時間の分布でならした、静脈の入口の濃さ */
export function venousCurve(inlet: Float32Array, stepMs: number): Float32Array {
  const shape = (MYOCARDIAL_TRANSIT_MS / MYOCARDIAL_SPREAD_MS) ** 2
  const theta = MYOCARDIAL_TRANSIT_MS / shape
  const length = Math.ceil((MYOCARDIAL_TRANSIT_MS + 5 * MYOCARDIAL_SPREAD_MS) / stepMs)
  const kernel = new Float64Array(length)
  let sum = 0
  for (let k = 1; k < length; k++) {
    const t = k * stepMs
    kernel[k] = Math.exp((shape - 1) * Math.log(t / theta) - t / theta)
    sum += kernel[k]!
  }
  const out = new Float32Array(inlet.length)
  for (let i = 0; i < inlet.length; i++) {
    let value = 0
    for (let k = 1; k < length && k <= i; k++) value += inlet[i - k]! * kernel[k]!
    out[i] = value / sum
  }
  return out
}

/** 心筋を出た造影剤が、静脈を通る間にも少しずつ時間方向に広がる。 */
function _sample(curve: Float32Array, ms: number): number {
  const at = ms / INLET_STEP_MS
  const i = Math.floor(at)
  if (i < 0 || i + 1 >= curve.length) return 0
  return curve[i]! + (curve[i + 1]! - curve[i]!) * (at - i)
}

function _returnAt(curve: Float32Array | undefined, ms: number, delay: number): number {
  if (!curve) return 0
  const spread = Math.min(600, 0.2 * delay)
  const t = ms - delay
  return (
    0.23 * _sample(curve, t + spread) +
    0.52 * _sample(curve, t) +
    0.25 * _sample(curve, t - 1.4 * spread)
  )
}

/** 注入の変更時だけ畳み込み直す。両側造影でも左右の静脈にそれぞれの流入を使う。 */
export function venousContrast(flow: VenousReturn) {
  const curves = new WeakMap<Float32Array, Float32Array>()
  const curve = (inlet?: Float32Array) => {
    if (!inlet) return undefined
    let result = curves.get(inlet)
    if (!result) {
      result = venousCurve(inlet, INLET_STEP_MS)
      curves.set(inlet, result)
    }
    return result
  }
  return (sources: ContrastSources, seconds: number, points: Float32Array) => {
    const left = curve(sources.lca?.inlet)
    const right = curve(sources.rca?.inlet)
    const time = seconds % LOOP_SECONDS
    const fade = 1 - MathUtils.smoothstep(time, LOOP_SECONDS - 0.9, LOOP_SECONDS)
    for (const { first, count, drains } of flow.paths) {
      for (let i = first; i < first + count; i++) {
        const slot = i * POINT_STRIDE + 4
        const delay = flow.points[slot]!
        const l = drains & 1 ? _returnAt(left, time * 1000, delay) : 0
        const r = drains & 2 ? _returnAt(right, time * 1000, delay) : 0
        points[slot] = Math.max(l, r) * flow.density[i]! * fade
      }
    }
  }
}

export function createVeinLayer(scene: Scene, veins: CoronaryVeins) {
  const flow = prepareVenousReturn(veins)
  const contrast = venousContrast(flow)
  // 心筋の染まりと同じ断面分布で、中心から縁へ連続的に濃度を落とす。
  const layer = new VesselLayer(flow.paths, 'iodine', 'blush')
  scene.add(layer.mesh)
  const points = new Float32Array(flow.points.length)
  return {
    segments: layer.segments,
    update(motion: HeartMotion, ms: number, seconds: number, sources: ContrastSources) {
      motion.displace(flow.points, POINT_STRIDE, ms, points)
      contrast(sources, seconds, points)
      layer.update(points)
    },
    dispose() {
      scene.remove(layer.mesh)
      layer.dispose()
    }
  }
}
