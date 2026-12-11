/**
 * 測定用の仮の冠動脈の木(計画の手順 1)。本物の解剖ではない。レンダラーの重さと見え方を確かめるためだけに、
 * 仮の心臓の形(heartShape.ts)の表面を走る枝を作る。拍動はコアの式(HeartMotion)で動かし、
 * ここでは造影剤の流入と流出だけを時刻から計算する。コアの冠動脈の木ができたら消す
 */
import { POINT_STRIDE, type Branch } from '../xray/vesselLayer'
import { heartPoint } from './heartShape'
import { SPECS } from './testTreeSpecs'

const _STEP_MM = 1
/** 血管は、心臓の表面から少し浮かせる(mm) */
const _LIFT_MM = 1.5

export interface TestTree {
  branches: Branch[]
  points: number
  /** 拡張末期の点。点ごとに [x, y, z, 半径, 入口部からの距離(mm)] */
  base: Float32Array
  /** カテーテル(別の層)の、拡張末期の点 [x, y, z, 半径, 濃さ] */
  catheter: Float32Array
}

export function buildTestTree(): TestTree {
  const branches: Branch[] = []
  const rows: number[][] = []
  const starts: number[] = []
  const lengths: number[] = []
  for (const spec of SPECS) {
    // 道筋を 1 mm ごとに取り直す
    const dense: [number, number, number][] = []
    for (let i = 0; i < spec.path.length - 1; i++) {
      const [psi0, h0] = spec.path[i]!
      const [psi1, h1] = spec.path[i + 1]!
      const from = heartPoint(h0, psi0, _LIFT_MM)
      const to = heartPoint(h1, psi1, _LIFT_MM)
      const span = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
      const steps = Math.max(1, Math.round(span / _STEP_MM))
      for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
        const f = k / steps
        // 小さな蛇行(見た目のため)
        const wiggle = 1.2 * Math.sin((dense.length + psi0) * 0.3)
        dense.push(heartPoint(h0 + (h1 - h0) * f, psi0 + (psi1 - psi0) * f + wiggle, _LIFT_MM))
      }
    }
    const offset = spec.parent
      ? starts[spec.parent[0]]! + lengths[spec.parent[0]]! * spec.parent[1]
      : 0
    const first = rows.length
    let along = 0
    dense.forEach((point, index) => {
      if (index > 0) {
        const prev = dense[index - 1]!
        along += Math.hypot(point[0] - prev[0], point[1] - prev[1], point[2] - prev[2])
      }
      const f = index / (dense.length - 1)
      let radius = spec.radius[0] + (spec.radius[1] - spec.radius[0]) * f
      // 前下行枝の中ほどに狭窄(見た目の確かめ)
      if (spec === SPECS[0]) radius *= 1 - 0.7 * Math.exp(-(((along - 48) / 4) ** 2))
      rows.push([...point, radius, offset + along])
    })
    starts.push(offset)
    lengths.push(along)
    branches.push({ first, count: dense.length })
  }
  // カテーテル: 足の側(大動脈)から、左の入口部(木の最初の点)へ
  const tip = rows[0]!
  const catheter: number[] = []
  for (let i = 0; i <= 60; i++) {
    const back = 1 - i / 60
    const bend = Math.sin((1 - back) * Math.PI) * 16
    catheter.push(
      tip[0]! - 10 * back + bend * 0.3,
      tip[1]! + 34 * back - bend,
      tip[2]! - 170 * back,
      0.9,
      1
    )
  }
  return {
    branches,
    points: rows.length,
    base: new Float32Array(rows.flat()),
    catheter: new Float32Array(catheter)
  }
}

/** 1 回の造影の長さ(秒) */
export const LOOP_SECONDS = 7
const _INJECT_AT_S = 0.8
const _INJECT_FOR_S = 3.4
const _SPEED_MM_S = 190

const _smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

/** 時刻(秒)の造影剤の濃さを、点ごとの 5 番目の値に書く(位置は、コアが動かした後の out をそのまま使う) */
export function fillContrast(tree: TestTree, seconds: number, out: Float32Array): void {
  const t = seconds % LOOP_SECONDS
  for (let i = 0; i < tree.points; i++) {
    const delay = tree.base[i * POINT_STRIDE + 4]! / _SPEED_MM_S
    const rise = _smooth((t - _INJECT_AT_S - delay) / 0.25)
    const fall = _smooth((t - _INJECT_AT_S - _INJECT_FOR_S - delay * 1.3) / 0.9)
    out[i * POINT_STRIDE + 4] = rise * (1 - fall)
  }
}
