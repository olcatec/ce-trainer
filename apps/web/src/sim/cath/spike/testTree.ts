/**
 * 冠動脈の木(コアが論文の計測値から作る)を、描く側の形にして、造影剤の流れを時刻から入れる。
 * 点ごとの「届くまでの時間」と「濃さ」はコアが病変も入れて決める(anatomy/flow.rs)。拍動はコアの式(HeartMotion)で動かす
 */
import type { VesselName } from '../aortaCore'
import type { CoronaryTree } from '../coronaryCore'
import type { LesionFeatures } from '../lesionSpec'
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
  /** 点ごとに [反対側の造影で側副血行路から届くまでの時間(ms), その濃さ] */
  cross: Float32Array
  features: LesionFeatures
}

/** 透視と 3D の表示用の木。追加した枝の先頭と、分岐元の点番号を対応させる。 */
export interface CineTree extends TestTree {
  terminalOrigins?: ReadonlyMap<number, number>
}

/** 拡張末期の中心線に沿って、直前の点からの長さを求める(mm)。 */
export function arterialStepMm(base: Float32Array, i: number): number {
  const b = i * POINT_STRIDE
  const a = b - POINT_STRIDE
  return Math.hypot(base[b]! - base[a]!, base[b + 1]! - base[a + 1]!, base[b + 2]! - base[a + 2]!)
}

/** 区域(SEGMENT_LABELS の番号)ごとに、最初に見つかる枝の、その区域のひと続きの点の番号 */
export function segmentRuns(tree: Pick<TestTree, 'branches' | 'segments'>): Map<number, number[]> {
  const found = new Map<number, number[]>()
  for (const branch of tree.branches) {
    for (let i = branch.first; i < branch.first + branch.count; i++) {
      const code = tree.segments[i]!
      if (!code) continue
      const list = found.get(code)
      // 区域の点は、最初に見つかった枝のものだけを使う
      if (!list) found.set(code, [i])
      else if (i > branch.first && list[list.length - 1] === i - 1) list.push(i)
    }
  }
  return found
}

/** 1 本の冠動脈の造影: 入口の濃さと、流れで進む時間(コアの inletCurve・flowTimeCurve。INLET_STEP_MS ごと) */
export interface ContrastSource {
  inlet: Float32Array
  /** 動脈の表示用。心筋の染まり・静脈相には元の inlet を使う。 */
  arterialInlet?: Float32Array
  flowTime: Float32Array
}

/** 造影している冠動脈ごとの造影(CTO の両側同時の造影では両方) */
export type ContrastSources = Partial<Record<VesselName, ContrastSource>>

export function treeFromCore(tree: CoronaryTree): TestTree {
  return {
    branches: tree.branches,
    points: tree.points.length / POINT_STRIDE,
    base: tree.points.slice(),
    side: tree.side,
    segments: tree.segments,
    density: tree.density,
    cross: tree.cross,
    features: tree.features
  }
}

/** 注入側の冠動脈の重心。撮影と角度選択で同じアイソセンターを使う。 */
export function coronaryCenter(tree: TestTree, side: number): [number, number, number] {
  const sum = [0, 0, 0]
  let count = 0
  for (let i = 0; i < tree.points; i++) {
    if (tree.side[i] !== side) continue
    for (let k = 0; k < 3; k++) sum[k]! += tree.base[i * POINT_STRIDE + k]!
    count++
  }
  return sum.map(v => v / Math.max(1, count)) as [number, number, number]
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
 * 時刻 seconds に、届くまでの時間 arrival(ms。流れで進む時間)の点にある造影剤の濃さを読む関数。
 * 造影剤は流れの多い拡張期に進み、収縮期にはほとんど止まって見える。濃さは入口の濃さ(inlet)を、その遅れだけずらして読む。
 * 先へ行くほど、造影剤の前後のふちがぼける
 */
export function contrastReader(
  { inlet, arterialInlet = inlet, flowTime }: ContrastSource,
  seconds: number
): (arrival: number) => number {
  const k = Math.min(
    flowTime.length - 1,
    Math.round(((seconds % LOOP_SECONDS) * 1000) / INLET_STEP_MS)
  )
  const now = flowTime[k]!
  const read = (target: number) => {
    if (target <= 0) return 0
    const at = _invert(flowTime, target)
    const i = Math.floor(at)
    const t = at - i
    return (arterialInlet[i] ?? 0) * (1 - t) + (arterialInlet[i + 1] ?? 0) * t
  }
  return arrival => {
    if (arrival >= 1e8) return 0
    // 主流と周囲の遅い流れを混ぜる。狭窄や側副路による長い遅れまで比例して広げない。
    const spread = Math.min(arrival, 600)
    const target = now - arrival
    return (
      0.12 * read(target + 0.19 * spread) +
      0.33 * read(target) +
      0.25 * read(target - 0.5 * spread) +
      0.19 * read(target - 1.2 * spread) +
      0.11 * read(target - 2.1 * spread)
    )
  }
}

/**
 * 時刻(秒)の造影剤の濃さを、点ごとの 5 番目の値に書く(位置は、コアが動かした後の out をそのまま使う)。
 * 造影されるのは、造影している冠動脈(sources)の枝と、そこから側副血行路で届く反対側の点(cross)
 */
export function fillContrastFrom(
  tree: TestTree,
  sources: ContrastSources,
  seconds: number,
  out: Float32Array
): void {
  const readers = [sources.lca, sources.rca].map(s => (s ? contrastReader(s, seconds) : null))
  for (let i = 0; i < tree.points; i++) {
    const slot = i * POINT_STRIDE + 4
    const side = tree.side[i]!
    const own = readers[side]
    const other = readers[1 - side]
    let value = own ? own(tree.base[slot]!) * tree.density[i]! : 0
    if (other && tree.cross[i * 2]! < 1e8)
      value = Math.max(value, other(tree.cross[i * 2]!) * tree.cross[i * 2 + 1]!)
    out[slot] = value
  }
}

/** 1 本の冠動脈(vessel)だけを造影したときの fillContrastFrom */
export function fillContrast(
  tree: TestTree,
  vessel: VesselName,
  inlet: Float32Array,
  flowTime: Float32Array,
  seconds: number,
  out: Float32Array
): void {
  fillContrastFrom(tree, { [vessel]: { inlet, flowTime } }, seconds, out)
}
