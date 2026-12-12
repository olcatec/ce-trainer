/** 太さのある管を球の列で表す道具(縦隔の構造 mediastinum.ts で使う) */
import type { Vec3 } from '../aortaCore'

/** 中心と半径(mm) */
export type Ball = readonly [number, number, number, number]

/** まわりの脂肪と壁の余白(mm) */
const _MARGIN_MM = 3
/** 管に沿って球を置く間隔(mm) */
const _STEP_MM = 2

export interface Tube {
  points: readonly Vec3[]
  radius: readonly number[]
}

/** 折れ線に沿って、半径を直線で補いながら球を並べる */
export function tubeBalls(tube: Tube, out: Ball[]): void {
  const { points, radius } = tube
  for (let s = 0; s < points.length - 1; s++) {
    const a = points[s]!
    const b = points[s + 1]!
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    const n = Math.max(1, Math.ceil(length / _STEP_MM))
    for (let k = 0; k <= n; k++) {
      const t = k / n
      out.push([
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
        radius[s]! + (radius[s + 1]! - radius[s]!) * t + _MARGIN_MM
      ])
    }
  }
}

export const same = (n: number, r: number) => Array.from({ length: n }, () => r)

/** 高さ z の、真ん中 ±15 mm の頂点の、いちばん前(−Y)の値。無ければ null */
export function frontAt(positions: ArrayLike<number>, midlineX: number, z: number): number | null {
  let front = Infinity
  for (let v = 0; v < positions.length; v += 3) {
    if (Math.abs(positions[v]! - midlineX) > 15 || Math.abs(positions[v + 2]! - z) > 10) continue
    front = Math.min(front, positions[v + 1]!)
  }
  return Number.isFinite(front) ? front : null
}

/** 縦の管(気管)の中心線: 10 mm ごとの輪切りの頂点の中心と、幅の半分 + 壁の 3 mm */
export function slicedTube(airway: ArrayLike<number>): Tube {
  const slices = new Map<number, number[]>()
  for (let v = 0; v < airway.length; v += 3) {
    const z = Math.round(airway[v + 2]! / 10) * 10
    const s = slices.get(z) ?? [Infinity, -Infinity, Infinity, -Infinity]
    s[0] = Math.min(s[0]!, airway[v]!)
    s[1] = Math.max(s[1]!, airway[v]!)
    s[2] = Math.min(s[2]!, airway[v + 1]!)
    s[3] = Math.max(s[3]!, airway[v + 1]!)
    slices.set(z, s)
  }
  const points: Vec3[] = []
  const radius: number[] = []
  for (const z of [...slices.keys()].sort((a, b) => a - b)) {
    const [x0, x1, y0, y1] = slices.get(z)!
    if (x1! - x0! < 4) continue
    points.push([(x0! + x1!) / 2, (y0! + y1!) / 2, z])
    // 気管の壁(2〜3 mm)とまわりの組織
    radius.push(Math.max(x1! - x0!, y1! - y0!) / 2 + 3)
  }
  return { points, radius }
}
