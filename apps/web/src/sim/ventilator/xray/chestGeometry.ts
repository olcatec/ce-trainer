/**
 * 胸部のレントゲンの形(患者の座標・mm。+X 左・+Y 背中側・+Z 頭側)。胸腔の高さの表(sim/shared/xray/assets/cavity.json)から、
 * 左右の肺・縦隔(心臓の影・上縦隔・大動脈弓)・陰影・チューブの道を作る。心カテの冠動脈の木・心臓の影には頼らない。
 * 縦の柱 (x, y) ごとに、肺の入る高さ [下, 上] を持つ(heightfield)。縦隔の所は柱から抜く(抜いた所は体幹の軟部のまま)。
 * 陰影は、肺の柱の中に「空気を軟部に戻す層」を何枚か重ねて作る(層ごとに閾値を変え、重なりの枚数で濃さを出す)。
 * 層は肺の柱の中にしか作らないので、陰影が肺の外に出たり、戻しすぎて軟部より白くなったりしない
 */
import { BufferAttribute, BufferGeometry } from 'three'
import {
  appendLayer,
  emptyLayer,
  settleEmpty,
  taperEdges,
  type Grid,
  type Layer
} from '@/sim/shared/xray/heightfield'
import type { ChestXraySpec, OpacityPattern } from './chestSpec'

export interface Cavity extends Grid {
  top: number[]
  bottom: number[]
  midlineX: number
  ribBounds: [number, number][]
}

export type Side = 'right' | 'left'
export type Vec3 = [number, number, number]

/** 気管の中心線(上から下)と気管分岐部(素材の気管の下の端) */
export interface Airway {
  centerline: Vec3[]
  carina: Vec3
}

/** 陰影の層の枚数(濃さの段の数) */
export const OPACITY_LEVELS = 8
/** これより薄い肺の区間は捨てる(mm) */
const _MIN_MM = 2
/** 心臓の影の半径(mm。横・前後・上下)【推定: 心胸郭比が 0.45〜0.5 になる大きさ】 */
const _HEART_RADIUS: Vec3 = [68, 55, 60]
/**
 * 上縦隔(気管・大血管)の半分の幅(mm)。下(心臓の影の上)で広く、胸郭の入口で細る。前後は y = 0 を中ほどに ±55 mm で、
 * 前と後ろで細る(透視で縁が硬くならないように)【推定: 大動脈弓の高さで幅 6〜8 cm】
 */
const _UPPER_MEDIASTINUM_HALF_MM: [number, number] = [36, 22]
/** 横隔膜のドームの盛り上がり(mm。右・左)と、その頂の正中からの距離【推定: 右は左より 1.5〜2 cm 高い】 */
const _DOME_MM = { right: 22, left: 14 }
const _DOME_LATERAL_MM = 70
/**
 * 肺尖のドーム: 胸腔の表の上の面は心カテの視野の上で切ってあるので、レントゲンでは肺尖を自前の形にする。
 * 頂は第 1 肋骨の上の少し下・正中から 55 mm 外。外へ・前後へ離れるほど下がる(外へ 110 mm で 90 mm)【推定】
 */
const _APEX_BELOW_RIB_TOP_MM = 12
const _APEX_LATERAL_MM = 55
const _APEX_DROP_PER_MM2 = 90 / 110 ** 2
/** 背中側の深い所(正中の近くの柱)を、ドームの低い所からこれより下へは伸ばさない【推定】 */
const _RECESS_MM = 20
/** 大動脈弓の膨らみ(左の上縦隔)の半径 */
const _AORTIC_KNOB_MM = 17

/** 素材の気管の点から、中心線と分岐部を求める(z を 6 mm ごとに区切って平均) */
export function airwayFrom(positions: ArrayLike<number>): Airway {
  const bins = new Map<number, { x: number; y: number; z: number; n: number }>()
  let minZ = Infinity
  for (let v = 0; v < positions.length; v += 3) {
    const z = positions[v + 2]!
    minZ = Math.min(minZ, z)
    const key = Math.floor(z / 6)
    const bin = bins.get(key) ?? { x: 0, y: 0, z: 0, n: 0 }
    bin.x += positions[v]!
    bin.y += positions[v + 1]!
    bin.z += z
    bin.n++
    bins.set(key, bin)
  }
  const centerline = [...bins.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, bin]): Vec3 => [bin.x / bin.n, bin.y / bin.n, bin.z / bin.n])
  const last = centerline.at(-1)!
  return { centerline, carina: [last[0], last[1], minZ] }
}

/** 肺門(肺が縮むときの中心)の位置 [x, z] */
export function hilum(
  cavity: Cavity,
  airway: Airway,
  side: Side,
  shiftMm: number
): [number, number] {
  const sign = side === 'left' ? 1 : -1
  return [cavity.midlineX + shiftMm + sign * 60, airway.carina[2] - 25]
}

/** 心臓の影の中心(縦隔の偏りを入れる)。下の端は、左の横隔膜の心臓の下あたりの高さに置く */
export function heartCenter(cavity: Cavity, shiftMm: number): Vec3 {
  const { x0, y0, nx, ny, stepMm, midlineX } = cavity
  let floor = -Infinity
  for (let j = 0; j < ny; j++) {
    const y = y0 + j * stepMm
    if (y < -60 || y > 20) continue
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * stepMm
      const k = j * nx + i
      if (x < midlineX + 20 || x > midlineX + 90) continue
      if (cavity.top[k]! - cavity.bottom[k]! > 1) floor = Math.max(floor, cavity.bottom[k]!)
    }
  }
  if (!Number.isFinite(floor)) floor = -120
  return [midlineX + 20 + shiftMm, -20, floor + _HEART_RADIUS[2] * 0.7]
}

/** 球(楕円体)と柱 (x, y) の重なりの高さ [下, 上] */
function _ellipsoidSpan(x: number, y: number, center: Vec3, radius: Vec3): [number, number] | null {
  const q = ((x - center[0]) / radius[0]) ** 2 + ((y - center[1]) / radius[1]) ** 2
  if (q >= 1) return null
  const half = radius[2] * Math.sqrt(1 - q)
  return [center[2] - half, center[2] + half]
}

export interface SideLayers {
  /** 肺(柱ごとに 1 つの区間。縦隔の所も含める) */
  lung: Layer
  /** 縦隔(心臓の影・上縦隔・大動脈弓)。肺の区間の中にだけ作り、肺の空気を軟部に戻す */
  mediastinum: Layer[]
  /** 柱 k の心臓の影の高さ(陰影を重ねない所) */
  heartSpan(k: number): [number, number] | null
}

/**
 * 片側の肺の柱(縮める前)。横隔膜の下がりはドームの頂ほど大きくする(過膨張で平らに、無気肺で持ち上がる)。
 * 縦隔は肺から抜かず、肺の中に「空気を戻す層」として作る(柱を上下 2 つに分けると、境の柱で層が重なって筋が出る)。
 * 縦隔の偏り shiftMm で、心臓の影・上縦隔・左右の境が動く
 */
export function sideLayers(
  cavity: Cavity,
  airway: Airway,
  side: Side,
  diaphragmMm: number,
  shiftMm: number
): SideLayers {
  const { x0, y0, nx, ny, stepMm, midlineX } = cavity
  const heart = heartCenter(cavity, shiftMm)
  const middle = midlineX + shiftMm * 0.6
  const knob: Vec3 = [middle + 32, 25, airway.carina[2] + 20]
  const isSide = (x: number) =>
    side === 'right' ? x < midlineX + shiftMm : x >= midlineX + shiftMm
  const sign = side === 'left' ? 1 : -1
  const apex: Vec3 = [
    midlineX + shiftMm * 0.3 + sign * _APEX_LATERAL_MM,
    30,
    cavity.ribBounds[2]![1] - _APEX_BELOW_RIB_TOP_MM
  ]
  const apexTop = (x: number, y: number) =>
    apex[2] - _APEX_DROP_PER_MM2 * ((x - apex[0]) ** 2 + ((y - apex[1]) / 0.8) ** 2)
  // ドームの高さの範囲(この側)。低い所は外側の肋骨横隔膜角あたり(背中側の深い柱は、ここから _RECESS_MM までに抑える)
  let low = Infinity
  let high = -Infinity
  for (let k = 0; k < nx * ny; k++) {
    const x = x0 + (k % nx) * stepMm
    if (!isSide(x) || cavity.top[k]! - cavity.bottom[k]! <= 1) continue
    high = Math.max(high, cavity.bottom[k]!)
    if (Math.abs(x - midlineX) > 60) low = Math.min(low, cavity.bottom[k]!)
  }
  low -= _RECESS_MM
  const lung = emptyLayer(cavity)
  const spans: ([number, number] | null)[] = new Array(nx * ny).fill(null)
  for (let j = 1; j < ny - 1; j++) {
    const y = y0 + j * stepMm
    for (let i = 1; i < nx - 1; i++) {
      const x = x0 + i * stepMm
      const k = j * nx + i
      if (!isSide(x) || cavity.top[k]! - cavity.bottom[k]! <= 1) continue
      // 胸腔の表の下の面は平らなので、ドームの盛り上がりを足す(頂の外へ 90 mm で 0)
      const bump =
        _DOME_MM[side] * Math.max(0, 1 - ((x - (midlineX + sign * _DOME_LATERAL_MM)) / 90) ** 2)
      // 正中の近く(背骨の両わき)は、背中側の深い所まで伸ばさない(透視で横隔膜の下に V 字の空気が出る)
      const floor = Math.abs(x - midlineX) < 60 ? low + _RECESS_MM : low
      const bottom = Math.max(cavity.bottom[k]!, floor) + bump
      const dome = high > low ? (bottom - low) / (high - low + _DOME_MM[side]) : 1
      let lo = bottom - diaphragmMm * (0.4 + 0.6 * dome)
      const hi = apexTop(x, y)
      // 心臓が横隔膜より下へ出る柱は、肺の下を心臓の下まで下げる(戻す層が肺の外に出ないように)
      const span = _ellipsoidSpan(x, y, heart, _HEART_RADIUS)
      if (span) lo = Math.min(lo, span[0])
      if (hi - lo <= _MIN_MM) continue
      lung.bottom[k] = lo
      lung.top[k] = hi
      lung.filled[k] = 1
      spans[k] = span
    }
  }
  taperEdges(cavity, [lung])
  const clip = (layer: Layer, k: number, from: number, to: number) => {
    if (!lung.filled[k]) return
    const b = Math.max(from, lung.bottom[k]!)
    const t = Math.min(to, lung.top[k]!)
    if (t - b < _MIN_MM) return
    layer.bottom[k] = b
    layer.top[k] = t
    layer.filled[k] = 1
  }
  const heartLayer = emptyLayer(cavity)
  const bandLayer = emptyLayer(cavity)
  const knobLayer = emptyLayer(cavity)
  for (let j = 1; j < ny - 1; j++) {
    const y = y0 + j * stepMm
    for (let i = 1; i < nx - 1; i++) {
      const x = x0 + i * stepMm
      const k = j * nx + i
      const span = spans[k]
      if (span) clip(heartLayer, k, span[0], span[1])
      // 上縦隔は心臓の影の中ほどの高さから(心臓の影のある柱は、その上から。重ねない)。幅は上へ細る(柱ごとに、
      // その幅に入る高さまで: 幅 w(z) は下 → 上で _UPPER_MEDIASTINUM_HALF_MM の 2 つの値をつなぐ)
      const depth = Math.sqrt(Math.max(0, 1 - (y / 55) ** 2))
      const [wide, narrow] = _UPPER_MEDIASTINUM_HALF_MM
      const dx = Math.abs(x - middle)
      const from = Math.max(heart[2], span?.[1] ?? -Infinity)
      const topZ = lung.top[k] ?? 0
      if (depth > 0 && dx < wide * depth) {
        // 幅が dx になる高さ(下の広い所から上の細い所へ、まっすぐ細る)
        const ratio = Math.min(1, Math.max(0, (wide * depth - dx) / ((wide - narrow) * depth)))
        clip(
          bandLayer,
          k,
          from,
          from + (topZ - from) * ratio + (dx < narrow * depth ? Infinity : 0)
        )
      }
      const knobSpan = _ellipsoidSpan(x, y, knob, [_AORTIC_KNOB_MM, _AORTIC_KNOB_MM, 22])
      if (knobSpan && !(dx < wide * depth)) clip(knobLayer, k, knobSpan[0], knobSpan[1])
    }
  }
  const mediastinum = [heartLayer, bandLayer, knobLayer]
  for (const layer of [lung, ...mediastinum]) settleEmpty(cavity, layer)
  return { lung, mediastinum, heartSpan: k => spans[k] ?? null }
}

/** 層を 1 つの閉じたメッシュに */
export function layersGeometry(cavity: Cavity, layers: readonly Layer[]): BufferGeometry {
  const positions: number[] = []
  const index: number[] = []
  for (const layer of layers) appendLayer(cavity, layer, positions, index)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setIndex(index)
  return geometry
}

/** 気胸: この側の点を、肺門 [hx, hz] へ scale だけ寄せる(前後 y はそのまま) */
export function shrinkToward(
  positions: Float32Array,
  hilumXZ: [number, number],
  scale: number,
  onSide: (x: number) => boolean = () => true
): void {
  if (scale >= 1) return
  const [hx, hz] = hilumXZ
  for (let v = 0; v < positions.length; v += 3) {
    if (!onSide(positions[v]!)) continue
    positions[v] = hx + (positions[v]! - hx) * scale
    positions[v + 2] = hz + (positions[v + 2]! - hz) * scale
  }
}

/** 決まった種の、0〜1 のなめらかな値の雑音(格子 cell mm の値を双線形でつなぐ) */
export function valueNoise(seed: number, cell: number): (x: number, y: number) => number {
  const hash = (i: number, j: number) => {
    let h = (i * 374761393 + j * 668265263 + seed * 2246822519) | 0
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
  return (x, y) => {
    const fx = x / cell
    const fy = y / cell
    const i = Math.floor(fx)
    const j = Math.floor(fy)
    const u = fx - i
    const w = fy - j
    const s = (t: number) => t * t * (3 - 2 * t)
    const a = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * s(u)
    const b = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * s(u)
    return a + (b - a) * s(w)
  }
}

/**
 * 陰影の強さの分布 f(x, y, z) = g(x, y) × h(z)(0〜1)。h は z について山が 1 つなので、
 * 閾値を超える所は柱ごとに 1 つの区間になる。背中側(+Y)が仰臥位で下になる側
 */
export function opacityField(
  pattern: OpacityPattern,
  cavity: Cavity,
  airway: Airway,
  side: Side,
  shiftMm: number
): { g: (x: number, y: number) => number; h: (z: number, lo: number, hi: number) => number } {
  const noise = valueNoise(side === 'right' ? 11 : 23, 22)
  const fine = valueNoise(side === 'right' ? 5 : 7, 9)
  const back = (y: number) => Math.min(1, Math.max(0, (y + 20) / 110))
  const [hx, hz] = hilum(cavity, airway, side, shiftMm)
  const patch = (x: number, y: number) => 0.65 * noise(x, y) + 0.35 * fine(x, y)
  switch (pattern) {
    case 'diffuse':
      // 両側のびまん性: 斑状で、背側・下肺に強い
      return {
        g: (x, y) => Math.min(1, (0.55 + 0.7 * patch(x, y)) * (0.8 + 0.2 * back(y))),
        h: (z, lo, hi) => 0.75 + 0.25 * (1 - (z - lo) / Math.max(1, hi - lo))
      }
    case 'perihilar':
      // 肺門の周り(蝶形): 末梢の 2〜3 cm は保たれる
      return {
        g: (x, y) => Math.exp(-(((x - hx) / 75) ** 2)) * (0.75 + 0.35 * patch(x, y)),
        h: z => Math.exp(-(((z - hz) / 85) ** 2))
      }
    case 'basal':
      // 下肺の背側の無気肺: 横隔膜の上 7 cm ほど
      return {
        g: (x, y) => (0.3 + 0.7 * back(y)) * (0.8 + 0.3 * patch(x, y)),
        h: (z, lo) => Math.max(0, 1 - (z - lo) / 70)
      }
    case 'none':
      return { g: () => 0, h: () => 0 }
  }
}

/**
 * 陰影の層(OPACITY_LEVELS 枚)。枚目 n は、f × strength が (n + 0.5) / 枚数 を超える区間。
 * 1 枚あたり「空気 ÷ 枚数」を軟部に戻すと、戻す量は f × strength × 空気になる
 */
export function opacityLayers(
  cavity: Cavity,
  lung: SideLayers,
  field: ReturnType<typeof opacityField>,
  strength: number
): Layer[] {
  const { x0, y0, nx, ny, stepMm } = cavity
  const layers: Layer[] = []
  if (strength <= 0) return layers
  for (let n = 0; n < OPACITY_LEVELS; n++) {
    const threshold = (n + 0.5) / OPACITY_LEVELS
    const layer = emptyLayer(cavity)
    for (let k = 0; k < nx * ny; k++) {
      const x = x0 + (k % nx) * stepMm
      const y = y0 + Math.floor(k / nx) * stepMm
      const g = field.g(x, y) * strength
      if (g <= threshold) continue
      if (!lung.lung.filled[k]) continue
      const lo = lung.lung.bottom[k]!
      const hi = lung.lung.top[k]!
      let first = Infinity
      let last = -Infinity
      for (let z = lo; z <= hi; z += 3) {
        if (g * field.h(z, lo, hi) > threshold) {
          first = Math.min(first, z)
          last = Math.max(last, z)
        }
      }
      let from = first
      let to = Math.min(last + 3, hi)
      // 心臓の影の所は縦隔の層が空気を戻しているので、重ねない(長い方を残す)
      const heart = lung.heartSpan(k)
      if (heart && from < heart[1] && to > heart[0]) {
        const below = heart[0] - from
        const above = to - heart[1]
        if (below >= above) to = heart[0]
        else from = heart[1]
      }
      if (to - from >= _MIN_MM) {
        layer.bottom[k] = from
        layer.top[k] = to
        layer.filled[k] = 1
      }
    }
    settleEmpty(cavity, layer)
    layers.push(layer)
  }
  return layers
}

/** 肺の中の血管のメッシュを、三角形の重心の側で左右に分ける */
export function splitBySide(geometry: BufferGeometry, midX: number): Record<Side, BufferGeometry> {
  const position = geometry.getAttribute('position')
  const index = geometry.index
  const count = index ? index.count : position.count
  const parts: Record<Side, number[]> = { right: [], left: [] }
  for (let t = 0; t < count; t += 3) {
    let sum = 0
    for (let c = 0; c < 3; c++) sum += position.getX(index ? index.getX(t + c) : t + c)
    const side: Side = sum / 3 < midX ? 'right' : 'left'
    for (let c = 0; c < 3; c++) {
      const v = index ? index.getX(t + c) : t + c
      parts[side].push(position.getX(v), position.getY(v), position.getZ(v))
    }
  }
  const make = (values: number[]) => {
    const out = new BufferGeometry()
    out.setAttribute('position', new BufferAttribute(new Float32Array(values), 3))
    return out
  }
  return { right: make(parts.right), left: make(parts.left) }
}

/**
 * チューブの道(上から先まで)。気管の中心線に沿い、先は分岐部の上 tipToCarinaMm。
 * 負(分岐部を越えた)なら、右の主気管支の向き(縦から 25 度)へ進める
 */
export function tubePath(airway: Airway, tipToCarinaMm: number, topZ: number): Vec3[] {
  const [cx, cy, cz] = airway.carina
  const points: Vec3[] = []
  const first = airway.centerline[0]!
  points.push([first[0], first[1] - 8, topZ])
  const tipZ = cz + Math.max(tipToCarinaMm, 0)
  for (const point of airway.centerline) {
    if (point[2] > tipZ + 4 && point[2] < topZ) points.push(point)
  }
  if (tipToCarinaMm >= 0) {
    const last = points.at(-1)!
    points.push([last[0] + (cx - last[0]) * 0.5, last[1] + (cy - last[1]) * 0.5, tipZ])
    return points
  }
  points.push([cx, cy, cz + 6])
  const angle = (25 * Math.PI) / 180
  const depth = -tipToCarinaMm
  points.push([cx - Math.sin(angle) * depth, cy + 4, cz - Math.cos(angle) * depth])
  return points
}

/** 主気管支(空気)の道: 右は短く急(縦から 25 度)、左は長くゆるい(45 度)【推定: 成人の平均の目安】 */
export function bronchusPath(airway: Airway, side: Side): Vec3[] {
  const [cx, cy, cz] = airway.carina
  const angle = ((side === 'right' ? 25 : 45) * Math.PI) / 180
  const length = side === 'right' ? 28 : 48
  const sign = side === 'right' ? -1 : 1
  const end: Vec3 = [cx + sign * Math.sin(angle) * length, cy + 6, cz - Math.cos(angle) * length]
  const tail: Vec3 =
    side === 'right'
      ? [end[0] - 6, end[1] + 4, end[2] - 30]
      : [end[0] + 14, end[1] + 6, end[2] - 18]
  return [[cx, cy, cz + 8], end, tail]
}

/** 仕様から、左右それぞれの縦隔の偏りを入れた肺の柱を作る */
export function chestLayers(
  cavity: Cavity,
  airway: Airway,
  spec: ChestXraySpec
): Record<Side, SideLayers> {
  return {
    right: sideLayers(cavity, airway, 'right', spec.right.diaphragmMm, spec.mediastinumShiftMm),
    left: sideLayers(cavity, airway, 'left', spec.left.diaphragmMm, spec.mediastinumShiftMm)
  }
}

/**
 * 体幹の輪郭(回転体の断面。[半径, z] を下から上へ。横の半径 1 に対する割合で、前後は呼び出す側が縮める)。
 * 胸と上腹部は横幅のまま、肩で少し張り出し、首で細る。上下の端は軸に戻して閉じる【推定: 成人の体格の目安】
 */
export function torsoProfile(halfWidth: number, ribTopZ: number): [number, number][] {
  const neck = 55 / halfWidth
  const shoulder = 1 + 40 / halfWidth
  return [
    [0, ribTopZ - 700],
    [1, ribTopZ - 690],
    [1, ribTopZ - 30],
    [shoulder, ribTopZ + 5],
    [shoulder * 0.92, ribTopZ + 35],
    [neck * 1.3, ribTopZ + 60],
    [neck, ribTopZ + 85],
    [neck, ribTopZ + 300],
    [0, ribTopZ + 310]
  ]
}
