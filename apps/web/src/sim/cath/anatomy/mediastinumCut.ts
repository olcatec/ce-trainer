/**
 * 縦隔が肺から抜く所(柱ごとの高さの区間)。縦隔の構造(mediastinum.ts の球)を輪切りにして、行ごとに左右の端を求め、
 * 前と後ろの端の角を丸める
 */
import type { Grid } from '@/sim/shared/xray/heightfield'
import type { Ball } from './tubes'

/** 縦隔を輪切りにする間隔(mm) */
const _SLICE_MM = 2
/** 輪切りの縦隔の、前と後ろの角を丸める半径(mm)。胸膜は縦隔を丸く包むので、肺の厚みが縦隔の手前でなだらかに減る */
const _CORNER_MM = 15

/** 輪切りの、縦隔のある行の左右の端(left・right)の、前と後ろの端の角を丸める(行の並びがとぎれる所が端) */
function roundCorners(left: Float32Array, right: Float32Array, stepMm: number): void {
  const ny = left.length
  const inside = (j: number) => j >= 0 && j < ny && right[j]! <= left[j]!
  for (let j = 0; j < ny; j++) {
    if (!inside(j)) continue
    // 端までの距離(行の中ほどから、とぎれる行の手前のふちまで)
    let a = 0
    while (inside(j - a - 1)) a++
    let b = 0
    while (inside(j + b + 1)) b++
    const edge = (Math.min(a, b) + 0.5) * stepMm
    if (edge >= _CORNER_MM) continue
    const shrink = _CORNER_MM - Math.sqrt(_CORNER_MM ** 2 - (_CORNER_MM - edge) ** 2)
    const width = left[j]! - right[j]!
    const cut = Math.min(shrink, width / 2)
    left[j] = left[j]! - cut
    right[j] = right[j]! + cut
  }
}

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
    roundCorners(left, right, stepMm)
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
