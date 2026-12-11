/**
 * 冠動脈の木(コアが論文の計測値から作る)を、描く側の形にして、造影剤の流れを時刻から入れる。
 * 拍動はコアの式(HeartMotion)で動かす。流れはまだ仮(一定の速さで入口部から先へ。狭窄の先の遅れは手順 7)
 */
import type { VesselName } from '../aortaCore'
import type { CoronaryTree } from '../coronaryCore'
import { POINT_STRIDE, type Branch } from '../xray/vesselLayer'

export interface TestTree {
  branches: Branch[]
  points: number
  /** 拡張末期の点。点ごとに [x, y, z, 半径, 入口部からの距離(mm)] */
  base: Float32Array
  /** 点ごとに、どちらの冠動脈か(0: 左・1: 右) */
  side: Uint8Array
  /** 点ごとの AHA の区域(SEGMENT_LABELS の番号) */
  segments: Uint8Array
}

export function treeFromCore(tree: CoronaryTree): TestTree {
  return {
    branches: tree.branches,
    points: tree.points.length / POINT_STRIDE,
    base: tree.points.slice(),
    side: tree.side,
    segments: tree.segments
  }
}

/**
 * 見え方の確かめのための狭窄(仮。病変はコアの手順 10 で入れる)。区域 segment の最初に見つかる枝の中ほどを、
 * 長さ lengthMm・狭窄度 percent(直径)で細くする
 */
export function narrowSegment(
  tree: TestTree,
  segment: number,
  percent: number,
  lengthMm = 8
): void {
  for (const branch of tree.branches) {
    const indices: number[] = []
    for (let i = branch.first; i < branch.first + branch.count; i++) {
      if (tree.segments[i] === segment) indices.push(i)
    }
    if (!indices.length) continue
    const middle = indices[Math.floor(indices.length / 2)]!
    const at = tree.base[middle * POINT_STRIDE + 4]!
    for (let i = branch.first; i < branch.first + branch.count; i++) {
      const d = tree.base[i * POINT_STRIDE + 4]! - at
      tree.base[i * POINT_STRIDE + 3]! *=
        1 - (percent / 100) * Math.exp(-((d / (lengthMm / 2)) ** 2))
    }
    return
  }
}

/** 1 回の造影の長さ(秒) */
export const LOOP_SECONDS = 7
/** 入口の濃さの表(コアの inletCurve)の刻み(ms) */
export const INLET_STEP_MS = 10
const _SPEED_MM_S = 190

/**
 * 時刻(秒)の造影剤の濃さを、点ごとの 5 番目の値に書く(位置は、コアが動かした後の out をそのまま使う)。
 * 造影されるのは、カテーテルをかけた側(vessel)の枝だけ。濃さは、入口の濃さ(inlet)を、流れの遅れだけずらして読む
 */
export function fillContrast(
  tree: TestTree,
  vessel: VesselName,
  inlet: Float32Array,
  seconds: number,
  out: Float32Array
): void {
  const ms = (seconds % LOOP_SECONDS) * 1000
  const wanted = vessel === 'rca' ? 1 : 0
  const read = (at: number) => {
    const index = Math.round(at / INLET_STEP_MS)
    return index < 0 || index >= inlet.length ? 0 : inlet[index]!
  }
  for (let i = 0; i < tree.points; i++) {
    const slot = i * POINT_STRIDE + 4
    if (tree.side[i] !== wanted) {
      out[slot] = 0
      continue
    }
    const delay = (tree.base[slot]! / _SPEED_MM_S) * 1000
    // 先へ行くほど、造影剤の前後のふちがぼける
    const spread = 40 + delay * 0.25
    const at = ms - delay
    out[slot] = (read(at - spread) + 2 * read(at) + read(at + spread)) / 4
  }
}
