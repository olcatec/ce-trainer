/**
 * 冠動脈の木(コアが論文の計測値から作る)を、描く側の形にして、造影剤の流れを時刻から入れる。
 * 点ごとの「届くまでの時間」と「濃さ」はコアが病変も入れて決める(anatomy/flow.rs)。拍動はコアの式(HeartMotion)で動かす
 */
import type { VesselName } from '../aortaCore'
import type { CoronaryTree } from '../coronaryCore'
import { POINT_STRIDE, type Branch } from '../xray/vesselLayer'

export interface TestTree {
  branches: Branch[]
  points: number
  /** 拡張末期の点。点ごとに [x, y, z, 半径, 造影剤が届くまでの時間(ms。流れで進む時間)] */
  base: Float32Array
  /** 点ごとに、どちらの冠動脈か(0: 左・1: 右) */
  side: Uint8Array
  /** 点ごとの AHA の区域(SEGMENT_LABELS の番号) */
  segments: Uint8Array
  /** 点ごとの、届く造影剤の濃さ(0〜1) */
  density: Float32Array
}

export function treeFromCore(tree: CoronaryTree): TestTree {
  return {
    branches: tree.branches,
    points: tree.points.length / POINT_STRIDE,
    base: tree.points.slice(),
    side: tree.side,
    segments: tree.segments,
    density: tree.density
  }
}

/** 1 回の造影の長さ(秒)。冠静脈が染まって右心房へ抜けるまで(静脈相。veinLayer.ts) */
export const LOOP_SECONDS = 10
/** 入口の濃さの表と、流れで進む時間の表(コアの inletCurve・flowTimeCurve)の刻み(ms) */
export const INLET_STEP_MS = 10

/** 増え続ける表 table の中で、値が target になる所(番号。小数) */
function _invert(table: Float32Array, target: number): number {
  if (target <= table[0]!) return 0
  let lo = 0
  let hi = table.length - 1
  if (target >= table[hi]!) return hi
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (table[mid]! < target) lo = mid
    else hi = mid
  }
  const span = table[hi]! - table[lo]! || 1
  return lo + (target - table[lo]!) / span
}

/**
 * 時刻(秒)の造影剤の濃さを、点ごとの 5 番目の値に書く(位置は、コアが動かした後の out をそのまま使う)。
 * 造影されるのは、カテーテルをかけた側(vessel)の枝だけ。点に届くまでの時間は「流れで進む時間」(flowTime)で数えるので、
 * 造影剤は流れの多い拡張期に進み、収縮期にはほとんど止まって見える。濃さは入口の濃さ(inlet)を、その遅れだけずらして読む
 */
export function fillContrast(
  tree: TestTree,
  vessel: VesselName,
  inlet: Float32Array,
  flowTime: Float32Array,
  seconds: number,
  out: Float32Array
): void {
  const k = Math.min(
    flowTime.length - 1,
    Math.round(((seconds % LOOP_SECONDS) * 1000) / INLET_STEP_MS)
  )
  const now = flowTime[k]!
  const wanted = vessel === 'rca' ? 1 : 0
  const read = (target: number) => {
    if (target <= 0) return 0
    const at = _invert(flowTime, target)
    const i = Math.floor(at)
    const t = at - i
    return (inlet[i] ?? 0) * (1 - t) + (inlet[i + 1] ?? 0) * t
  }
  for (let i = 0; i < tree.points; i++) {
    const slot = i * POINT_STRIDE + 4
    if (tree.side[i] !== wanted) {
      out[slot] = 0
      continue
    }
    const arrival = tree.base[slot]!
    // 先へ行くほど、造影剤の前後のふちがぼける
    const spread = 40 + Math.min(arrival, 3000) * 0.25
    const target = now - arrival
    const value = (read(target - spread) + 2 * read(target) + read(target + spread)) / 4
    out[slot] = value * tree.density[i]!
  }
}
