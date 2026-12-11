/**
 * 肺(空気の入る所)のメッシュ。BodyParts3D には肺の表面が無いので、胸郭の内側と横隔膜のドームから作った胸腔の高さの表
 * (tools/cath-anatomy の cavity.json)から作る。縦の柱 (x, y) ごとに、肺の入る高さ [下, 上] を持つ 2 枚の面(上と下)を
 * つないだ閉じた面。肺の無い柱は上と下を同じ高さにする(厚み 0)。
 * 縦隔の真ん中の帯(脊椎の中心 ± MEDIASTINUM_HALF_MM)は、心臓のある高さだけを残す(心臓の影は、肺の空気を足し戻すので、
 * そこは軟部になる)。大血管・気管の高さ(心臓より上)は肺にしない。心臓が横隔膜より下へ出る柱は、肺の下を心臓の下まで下げる
 */
import { BufferAttribute, BufferGeometry } from 'three'

export interface Cavity {
  x0: number
  y0: number
  nx: number
  ny: number
  stepMm: number
  top: number[]
  bottom: number[]
  midlineX: number
}

/** 縦隔の帯の半分の幅(mm) */
export const MEDIASTINUM_HALF_MM = 28

/** 柱 (i, j) の、心臓のある高さ [下, 上](無ければ null) */
export type HeartColumns = (i: number, j: number) => readonly [number, number] | null

/** 心臓の頂点から、柱ごとの心臓の高さの範囲を作る(となりの柱にも広げる) */
export function heartColumns(cavity: Cavity, vertices: Float32Array): HeartColumns {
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

/** 肺のメッシュ(患者の座標・mm) */
export function buildLungGeometry(cavity: Cavity, heart: HeartColumns): BufferGeometry {
  const { x0, y0, nx, ny, stepMm, midlineX } = cavity
  const top = new Float32Array(nx * ny)
  const bottom = new Float32Array(nx * ny)
  const filled = new Uint8Array(nx * ny)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      let lo = cavity.bottom[k]!
      let hi = cavity.top[k]!
      const edge = i === 0 || j === 0 || i === nx - 1 || j === ny - 1
      const range = heart(i, j)
      if (Math.abs(x0 + i * stepMm - midlineX) < MEDIASTINUM_HALF_MM) {
        if (range) {
          lo = Math.max(lo, range[0])
          hi = Math.min(hi, range[1])
        } else {
          hi = lo
        }
      } else if (range && hi > lo) {
        // 心臓が横隔膜より下へ出る柱は、肺の下を心臓の下まで下げる(心臓の影の足し戻しが、肺の中で打ち消し合うように)
        lo = Math.min(lo, range[0])
      }
      if (!edge && hi - lo > 1) {
        top[k] = hi
        bottom[k] = lo
        filled[k] = 1
      }
    }
  }
  // 空の柱は、となりの肺の柱の中ほどの高さにそろえる(上と下が同じ。厚み 0)
  for (let pass = 0; pass < 4; pass++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        if (filled[k]) continue
        let sum = 0
        let n = 0
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1]
        ] as const) {
          const ii = i + di
          const jj = j + dj
          if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue
          const kk = jj * nx + ii
          if (filled[kk] || top[kk] !== 0) {
            sum += (top[kk]! + bottom[kk]!) / 2
            n++
          }
        }
        if (n) top[k] = bottom[k] = sum / n
      }
    }
  }
  const positions = new Float32Array(nx * ny * 2 * 3)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      const x = x0 + i * stepMm
      const y = y0 + j * stepMm
      positions.set([x, y, top[k]!], k * 3)
      positions.set([x, y, bottom[k]!], (nx * ny + k) * 3)
    }
  }
  const index: number[] = []
  const t = (i: number, j: number) => j * nx + i
  const b = (i: number, j: number) => nx * ny + j * nx + i
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      // 上の面は上(+Z)向き、下の面は下向き
      index.push(t(i, j), t(i + 1, j), t(i + 1, j + 1), t(i, j), t(i + 1, j + 1), t(i, j + 1))
      index.push(b(i, j), b(i + 1, j + 1), b(i + 1, j), b(i, j), b(i, j + 1), b(i + 1, j + 1))
    }
  }
  // 表のふちで、上と下の面をつなぐ(ふちの柱は空なので、壁は厚み 0)
  const ring: [number, number][] = []
  for (let i = 0; i < nx - 1; i++) ring.push([i, 0])
  for (let j = 0; j < ny - 1; j++) ring.push([nx - 1, j])
  for (let i = nx - 1; i > 0; i--) ring.push([i, ny - 1])
  for (let j = ny - 1; j > 0; j--) ring.push([0, j])
  for (let r = 0; r < ring.length; r++) {
    const [i0, j0] = ring[r]!
    const [i1, j1] = ring[(r + 1) % ring.length]!
    index.push(t(i0, j0), b(i0, j0), b(i1, j1), t(i0, j0), b(i1, j1), t(i1, j1))
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setIndex(index)
  return geometry
}
