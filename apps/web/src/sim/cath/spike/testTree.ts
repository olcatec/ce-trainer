/**
 * 測定用の仮の冠動脈の木(計画の手順 1)。本物の解剖ではない。レンダラーの重さと見え方を確かめるためだけに、
 * 楕円体の表面を走る枝を作り、拍動・造影剤の流入と流出を時刻から計算する。コア(crates/sim-cath)ができたら消す
 */
import { POINT_STRIDE, type Branch } from '../xray/vesselLayer'
import { HEART as _HEART, SPECS as _SPECS } from './testTreeSpecs'

const _STEP_MM = 1

const _RAD = Math.PI / 180

function _onHeart(lon: number, lat: number): [number, number, number] {
  const a = lon * _RAD
  const b = lat * _RAD
  return [
    _HEART[0] * Math.cos(b) * Math.cos(a),
    _HEART[1] * Math.cos(b) * Math.sin(a),
    _HEART[2] * Math.sin(b)
  ]
}

export interface TestTree {
  branches: Branch[]
  points: number
  /** 点ごとの元の位置(3)・元の半径・入口部からの距離(mm) */
  base: Float32Array
  /** カテーテル(別の層): 点の並び [x, y, z, 半径, 濃さ] */
  catheter: Float32Array
}

export function buildTestTree(): TestTree {
  const branches: Branch[] = []
  const rows: number[][] = []
  const starts: number[] = []
  const lengths: number[] = []
  for (const spec of _SPECS) {
    const lonA = spec.path[0]![0]
    // 折れ線を 1 mm ごとに取り直す
    const dense: [number, number, number][] = []
    for (let i = 0; i < spec.path.length - 1; i++) {
      const [lon0, lat0] = spec.path[i]!
      const [lon1, lat1] = spec.path[i + 1]!
      const from = _onHeart(lon0, lat0)
      const to = _onHeart(lon1, lat1)
      const span = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
      const steps = Math.max(1, Math.round(span / _STEP_MM))
      for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
        const f = k / steps
        // 小さな蛇行(見た目のため)
        const wiggle = 1.5 * Math.sin((dense.length + lonA) * 0.35)
        dense.push(_onHeart(lon0 + (lon1 - lon0) * f + wiggle * 0.4, lat0 + (lat1 - lat0) * f))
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
      if (spec === _SPECS[0]) radius *= 1 - 0.7 * Math.exp(-(((along - 48) / 4) ** 2))
      rows.push([...point, radius, offset + along])
    })
    starts.push(offset)
    lengths.push(along)
    branches.push({ first, count: dense.length })
  }
  const base = new Float32Array(rows.flat())
  // カテーテル: 下(大動脈)から左の入口部へ
  const tip = _onHeart(-55, 62)
  const catheter: number[] = []
  for (let i = 0; i <= 60; i++) {
    const f = i / 60
    const bend = Math.sin(f * Math.PI) * 18
    catheter.push(
      tip[0] + 14 * (1 - f) + bend * 0.3,
      tip[1] + 30 * (1 - f) - bend,
      tip[2] - 160 * (1 - f) + 12,
      0.9,
      1
    )
  }
  return { branches, points: rows.length, base, catheter: new Float32Array(catheter) }
}

const _LOOP_S = 7
const _INJECT_AT_S = 0.8
const _INJECT_FOR_S = 3.4
const _SPEED_MM_S = 190
const _BEAT_S = 0.86

const _smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

/** 時刻(秒)の、点ごとの [x, y, z, 半径, 濃さ] を out に書く */
export function animateTestTree(tree: TestTree, seconds: number, out: Float32Array): void {
  const t = seconds % _LOOP_S
  const phase = (seconds % _BEAT_S) / _BEAT_S
  // 収縮(拍の最初の 35 %)で縮み、弁輪が心尖の側へ下がる
  const squeeze = phase < 0.35 ? Math.sin((Math.PI * phase) / 0.35) ** 2 : 0
  for (let i = 0; i < tree.points; i++) {
    const p = i * 5
    const o = i * POINT_STRIDE
    const z = tree.base[p + 2]!
    const height = (z / _HEART[2] + 1) / 2
    const twist = 0.06 * squeeze * (1 - height)
    const x = tree.base[p]! * (1 - 0.1 * squeeze)
    const y = tree.base[p + 1]! * (1 - 0.1 * squeeze)
    out[o] = x * Math.cos(twist) - y * Math.sin(twist)
    out[o + 1] = x * Math.sin(twist) + y * Math.cos(twist)
    out[o + 2] = z - 9 * squeeze * height
    out[o + 3] = tree.base[p + 3]!
    const delay = tree.base[p + 4]! / _SPEED_MM_S
    const rise = _smooth((t - _INJECT_AT_S - delay) / 0.25)
    const fall = _smooth((t - _INJECT_AT_S - _INJECT_FOR_S - delay * 1.3) / 0.9)
    out[o + 4] = rise * (1 - fall)
  }
}
