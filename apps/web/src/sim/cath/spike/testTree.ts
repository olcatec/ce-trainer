/**
 * 測定用の仮の冠動脈の木(計画の手順 1)。本物の解剖ではない。レンダラーの重さと見え方を確かめるためだけに、
 * 仮の心臓の形(heartShape.ts)の表面を走る枝を作る。左右の本幹は、大動脈の入口部から始まる。
 * 拍動はコアの式(HeartMotion)で動かし、ここでは造影剤の流入と流出だけを時刻から計算する。
 * コアの冠動脈の木ができたら消す
 */
import type { Ostium, VesselName } from '../aortaCore'
import { POINT_STRIDE, type Branch } from '../xray/vesselLayer'
import { heartPoint } from './heartShape'
import { SPECS } from './testTreeSpecs'

const _STEP_MM = 1
/** 血管は、心臓の表面から少し浮かせる(mm) */
const _LIFT_MM = 1.5

type Vec = [number, number, number]

export interface TestTree {
  branches: Branch[]
  points: number
  /** 拡張末期の点。点ごとに [x, y, z, 半径, 入口部からの距離(mm)] */
  base: Float32Array
  /** 点ごとに、どちらの冠動脈か(0: 左・1: 右) */
  side: Uint8Array
}

/** 入口部(向き outward)から、表面の最初の点(向き ahead)までを、なめらかにつなぐ点(1 mm ごと。両端は含めない) */
function _connector(ostium: Ostium, to: Vec, next: Vec): Vec[] {
  const from = ostium.position
  const span = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
  const ahead = Math.hypot(next[0] - to[0], next[1] - to[1], next[2] - to[2]) || 1
  const pull = span * 0.9
  const steps = Math.max(2, Math.round(span / _STEP_MM))
  const out: Vec[] = []
  for (let k = 0; k < steps; k++) {
    const t = k / steps
    const t2 = t * t
    const t3 = t2 * t
    // 3 次のエルミート補間(入口部では冠動脈が出ていく向き、表面では枝の向き)
    out.push(
      [0, 1, 2].map(
        i =>
          (2 * t3 - 3 * t2 + 1) * from[i]! +
          (t3 - 2 * t2 + t) * ostium.outward[i]! * pull +
          (-2 * t3 + 3 * t2) * to[i]! +
          (((t3 - t2) * (next[i]! - to[i]!)) / ahead) * pull
      ) as Vec
    )
  }
  return out
}

export function buildTestTree(ostia: Record<VesselName, Ostium>): TestTree {
  const branches: Branch[] = []
  const rows: number[][] = []
  const side: number[] = []
  const starts: number[] = []
  const lengths: number[] = []
  for (const spec of SPECS) {
    // 道筋を 1 mm ごとに取り直す
    const dense: Vec[] = []
    for (let i = 0; i < spec.path.length - 1; i++) {
      const [psi0, h0] = spec.path[i]!
      const [psi1, h1] = spec.path[i + 1]!
      const from = heartPoint(h0, psi0, _LIFT_MM)
      const to = heartPoint(h1, psi1, _LIFT_MM)
      const span = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
      const steps = Math.max(1, Math.round(span / _STEP_MM))
      for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
        const f = k / steps
        // 小さな蛇行(見た目のため)。入口部とのつなぎ目では 0 から始める
        const wiggle = 1.2 * Math.sin(dense.length * 0.3)
        dense.push(heartPoint(h0 + (h1 - h0) * f, psi0 + (psi1 - psi0) * f + wiggle, _LIFT_MM))
      }
    }
    // 本幹は、入口部から表面の最初の点までをつなぐ
    const lead = spec.fromOstium ? _connector(ostia[spec.vessel], dense[0]!, dense[4]!) : []
    const all = [...lead, ...dense]
    const offset = spec.parent
      ? starts[spec.parent[0]]! + lengths[spec.parent[0]]! * spec.parent[1]
      : 0
    const first = rows.length
    let along = 0
    let onSurface = 0
    all.forEach((point, index) => {
      if (index > 0) {
        const prev = all[index - 1]!
        const step = Math.hypot(point[0] - prev[0], point[1] - prev[1], point[2] - prev[2])
        along += step
        if (index > lead.length) onSurface += step
      }
      const f = Math.max(0, index - lead.length) / (dense.length - 1)
      let radius = spec.radius[0] + (spec.radius[1] - spec.radius[0]) * f
      // 前下行枝の中ほどに狭窄(見た目の確かめ)
      if (spec === SPECS[0]) radius *= 1 - 0.7 * Math.exp(-(((onSurface - 48) / 4) ** 2))
      rows.push([...point, radius, offset + along])
      side.push(spec.vessel === 'rca' ? 1 : 0)
    })
    starts.push(offset)
    lengths.push(along)
    branches.push({ first, count: all.length })
  }
  return {
    branches,
    points: rows.length,
    base: new Float32Array(rows.flat()),
    side: new Uint8Array(side)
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
