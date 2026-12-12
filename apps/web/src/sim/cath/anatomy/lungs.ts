/**
 * 肺(空気の入る所)のメッシュ。BodyParts3D には肺の表面が無いので、胸郭の内側と横隔膜のドームから作った胸腔の高さの表
 * (tools/cath-anatomy の cavity.json)から作る。縦の柱 (x, y) ごとに、肺の入る高さを持つ。
 * 縦隔は、構造(大血管・気管・食道など。mediastinum.ts の球)と、その間を柱から抜く。抜いた後に肺が上と下に分かれる柱
 * (大動脈弓の上と下など)があるので、層を 2 枚(下と上)持つ。
 * 心臓の所は抜かない(心臓の影は、肺の空気を足し戻すので、そこは軟部になる)。心臓が横隔膜より下へ出る柱は、
 * 肺の下を心臓の下まで下げる(心臓の影の足し戻しが、肺の中で打ち消し合うように)
 */
import { BufferAttribute, BufferGeometry } from 'three'
import { appendLayer, emptyLayer, settleEmpty, type Grid, type Layer } from './heightfield'
import type { Ball } from './tubes'

export interface Cavity extends Grid {
  top: number[]
  bottom: number[]
  midlineX: number
}

/** 柱 (i, j) の、心臓のある高さ [下, 上](無ければ null) */
export type HeartColumns = (i: number, j: number) => readonly [number, number] | null

/** これより薄い肺の区間は捨てる(mm) */
const _MIN_MM = 2

/** 心臓の頂点から、柱ごとの心臓の高さの範囲を作る(となりの柱にも広げる) */
export function heartColumns(cavity: Grid, vertices: Float32Array): HeartColumns {
  const { x0, y0, nx, ny, stepMm } = cavity
  const low = new Float32Array(nx * ny).fill(Infinity)
  const high = new Float32Array(nx * ny).fill(-Infinity)
  for (let v = 0; v < vertices.length; v += 3) {
    const i = Math.round((vertices[v]! - x0) / stepMm)
    const j = Math.round((vertices[v + 1]! - y0) / stepMm)
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        const ii = i + di
        const jj = j + dj
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue
        const k = jj * nx + ii
        low[k] = Math.min(low[k]!, vertices[v + 2]!)
        high[k] = Math.max(high[k]!, vertices[v + 2]!)
      }
    }
  }
  return (i, j) => {
    const k = j * nx + i
    return Number.isFinite(low[k]!) ? [low[k]!, high[k]!] : null
  }
}

/** 縦隔を輪切りにする間隔(mm) */
const _SLICE_MM = 2

/**
 * 柱ごとの、縦隔が占める高さの区間 [下, 上] の並び。輪切りごとに、球の断面(円)を前後の行 (y) ごとに見て、
 * 同じ行の円の左端から右端までを縦隔にする(縦隔は胸膜に包まれた 1 つのかたまりで、構造の間に肺は入らない)。
 * 肺が入るのは、縦隔の左右と、構造の無い行(前と後ろの肺の合わさる所)だけ
 */
export function mediastinumColumns(
  grid: Grid,
  balls: readonly Ball[]
): Map<number, [number, number][]> {
  const { x0, y0, nx, ny, stepMm } = grid
  const columns = new Map<number, [number, number][]>()
  if (!balls.length) return columns
  const zMin = Math.min(...balls.map(b => b[2] - b[3]))
  const zMax = Math.max(...balls.map(b => b[2] + b[3]))
  const left = new Float32Array(ny)
  const right = new Float32Array(ny)
  for (let z = zMin; z <= zMax; z += _SLICE_MM) {
    left.fill(-Infinity)
    right.fill(Infinity)
    for (const [cx, cy, cz, r] of balls) {
      const r2 = r * r - (z - cz) ** 2
      if (r2 <= 0) continue
      const rz = Math.sqrt(r2)
      const j0 = Math.max(0, Math.ceil((cy - rz - y0) / stepMm))
      const j1 = Math.min(ny - 1, Math.floor((cy + rz - y0) / stepMm))
      for (let j = j0; j <= j1; j++) {
        const half = Math.sqrt(Math.max(0, r2 - (y0 + j * stepMm - cy) ** 2))
        left[j] = Math.max(left[j]!, cx + half)
        right[j] = Math.min(right[j]!, cx - half)
      }
    }
    for (let j = 0; j < ny; j++) {
      if (right[j]! > left[j]!) continue
      const i0 = Math.max(0, Math.ceil((right[j]! - x0) / stepMm))
      const i1 = Math.min(nx - 1, Math.floor((left[j]! - x0) / stepMm))
      for (let i = i0; i <= i1; i++) {
        const k = j * nx + i
        const list = columns.get(k) ?? []
        const last = list.at(-1)
        // 続いている輪切りは 1 つの区間にまとめる
        if (last && last[1] >= z - _SLICE_MM / 2 - 1e-6) last[1] = z + _SLICE_MM / 2
        else list.push([z - _SLICE_MM / 2, z + _SLICE_MM / 2])
        columns.set(k, list)
      }
    }
  }
  return columns
}

/** [lo, hi] から、cuts(心臓の範囲 keep の所は抜かない)を抜いた区間の並び(下から) */
export function subtract(
  lo: number,
  hi: number,
  cuts: readonly (readonly [number, number])[],
  keep: readonly [number, number] | null
): [number, number][] {
  const pieces: [number, number][] = []
  for (const [a, b] of cuts) {
    if (!keep || b <= keep[0] || a >= keep[1]) pieces.push([a, b])
    else {
      if (a < keep[0]) pieces.push([a, keep[0]])
      if (b > keep[1]) pieces.push([keep[1], b])
    }
  }
  pieces.sort((p, q) => p[0] - q[0])
  const out: [number, number][] = []
  let z = lo
  for (const [a, b] of pieces) {
    if (b <= z) continue
    if (a >= hi) break
    if (a - z >= _MIN_MM) out.push([z, a])
    z = Math.max(z, b)
  }
  if (hi - z >= _MIN_MM) out.push([z, hi])
  return out
}

/** 肺の 2 枚の層(下と上)。balls は縦隔の構造 */
export interface LungLayers {
  lower: Layer
  upper: Layer
}

export function lungLayers(
  cavity: Cavity,
  heart: HeartColumns,
  balls: readonly Ball[]
): LungLayers {
  const { nx, ny } = cavity
  const cuts = mediastinumColumns(cavity, balls)
  const lower = emptyLayer(cavity)
  const upper = emptyLayer(cavity)
  for (let j = 1; j < ny - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i
      let lo = cavity.bottom[k]!
      const hi = cavity.top[k]!
      if (hi - lo <= 1) continue
      const range = heart(i, j)
      if (range) lo = Math.min(lo, range[0])
      let parts = subtract(lo, hi, cuts.get(k) ?? [], range)
      if (parts.length > 2) {
        // 長い 2 つだけ残す(下から並べ直す)
        parts = parts
          .sort((p, q) => q[1] - q[0] - (p[1] - p[0]))
          .slice(0, 2)
          .sort((p, q) => p[0] - q[0])
      }
      parts.forEach(([bottom, top], n) => {
        const layer = n ? upper : lower
        layer.bottom[k] = bottom
        layer.top[k] = top
        layer.filled[k] = 1
      })
    }
  }
  settleEmpty(cavity, lower)
  // 上の層の空の柱は、下の層の上の面にそろえる(上の層が、下の層と重ならないように)
  for (let k = 0; k < nx * ny; k++) {
    if (!upper.filled[k]) upper.top[k] = upper.bottom[k] = lower.top[k]!
  }
  return { lower, upper }
}

/** 肺のメッシュ(患者の座標・mm) */
export function buildLungGeometry(cavity: Cavity, layers: LungLayers): BufferGeometry {
  const positions: number[] = []
  const index: number[] = []
  appendLayer(cavity, layers.lower, positions, index)
  appendLayer(cavity, layers.upper, positions, index)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setIndex(index)
  return geometry
}
