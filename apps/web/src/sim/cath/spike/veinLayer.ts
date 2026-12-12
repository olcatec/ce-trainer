/**
 * 冠静脈の層(静脈相)。冠動脈の造影の後、少し空けて大心静脈・冠静脈洞がわずかに染まり、右心房へ抜ける。
 * 静脈の入口の濃さ = 冠動脈の入口の濃さ(inlet)を、心筋を通る時間の分布(ガンマ分布。平均 MYOCARDIAL_TRANSIT_MS)で
 * ならしたもの。静脈の点は、それを静脈の中を進む時間(コアの delay_ms)だけ遅らせて読み、点の濃さを掛ける。
 * 心筋を通る時間は、冠循環の平均通過時間の目安(数秒)からの仮の値(調整の画面で確かめる)
 */
import type { Scene } from 'three'
import type { VesselName } from '../aortaCore'
import type { CoronaryVeins } from '../coronaryCore'
import type { HeartMotion } from '../core'
import { POINT_STRIDE, VesselLayer } from '../xray/vesselLayer'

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

export interface VeinLayer {
  /** 拍動で動かし(motion・時刻 ms)、造影した側 vessel の静脈に、時刻 seconds の濃さを入れる */
  update(
    motion: HeartMotion,
    ms: number,
    seconds: number,
    vessel: VesselName,
    curve: Float32Array,
    stepMs: number
  ): void
  dispose(): void
}

export function createVeinLayer(scene: Scene, veins: CoronaryVeins): VeinLayer {
  const layer = new VesselLayer(veins.list, 'iodine')
  scene.add(layer.mesh)
  const points = new Float32Array(veins.points.length)
  return {
    update(motion, ms, seconds, vessel, curve, stepMs) {
      motion.displace(veins.points, POINT_STRIDE, ms, points)
      const bit = vessel === 'rca' ? 2 : 1
      const read = (t: number) => {
        const at = t / stepMs
        const i = Math.floor(at)
        if (i < 0 || i + 1 >= curve.length) return 0
        return curve[i]! + (curve[i + 1]! - curve[i]!) * (at - i)
      }
      for (const vein of veins.list) {
        const drained = (vein.drains & bit) !== 0
        for (let i = vein.first; i < vein.first + vein.count; i++) {
          const slot = i * POINT_STRIDE + 4
          points[slot] = drained
            ? read(seconds * 1000 - veins.points[slot]!) * veins.density[i]!
            : 0
        }
      }
      layer.update(points)
    },
    dispose() {
      scene.remove(layer.mesh)
      layer.dispose()
    }
  }
}
