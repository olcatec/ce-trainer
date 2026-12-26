import type { Ray } from 'three'
import type { Panel } from '@/sim/cleaning/faces'

export interface Contour {
  w: number
  h: number
  /** 0は対象外。128を機器の中心とする相対奥行き。 */
  samples: Uint8Array
  scale: number
}

export function contourMask(c: Contour) {
  const { w, h, samples } = c
  const cells = samples.map((v, i) => {
    if (!v) return 0
    const x = i % w
    if (
      !x ||
      x === w - 1 ||
      !samples[i - 1] ||
      !samples[i + 1] ||
      !samples[i - w] ||
      !samples[i + w]
    )
      return 2
    return 1
  })
  return { width: w, height: h, cells, fine: cells.map(cell => Number(cell === 2)) }
}
export function contourDepth(p: Panel, c: Contour, x: number, y: number) {
  const i = Math.floor(((x - p.x) / p.width + 0.5) * c.w)
  const j = Math.floor(((y - p.y) / p.height + 0.5) * c.h)
  const v = i >= 0 && i < c.w && j >= 0 && j < c.h ? c.samples[j * c.w + i] : 0
  return v ? (v - 128) * c.scale : undefined
}

/** 視線に沿って手前から奥へ進み、格子の奥行きと一致する最初の外装を選ぶ。 */
export function traceContour(ray: Ray, p: Panel, c: Contour, nx: number, nz: number) {
  const { origin: o, direction: d } = ray
  const top = p.face === 'top'
  const dz = top ? d.y : d.x * nx + d.z * nz
  if (dz > -0.16) return
  const z = (top ? o.y : o.x * nx + o.z * nz) - p.z
  const ox = top ? o.x : o.x * nz - o.z * nx,
    oy = top ? -o.z : o.y
  const dx = top ? d.x : d.x * nz - d.z * nx,
    dy = top ? -d.z : d.y
  const start = Math.max(0, (126 * c.scale - z) / dz),
    end = (-126 * c.scale - z) / dz
  const step = Math.min(
    (c.scale * 2) / -dz,
    p.width / c.w / Math.max(0.01, Math.abs(dx)),
    p.height / c.h / Math.max(0.01, Math.abs(dy))
  )
  for (let t = start; t <= end; t += step) {
    const x = ox + dx * t,
      y = oy + dy * t
    const depth = contourDepth(p, c, x, y)
    if (depth === undefined || Math.abs(z + dz * t - depth) > 1.1 * c.scale) continue
    const distance = (depth - z) / dz
    const u = ox + dx * distance,
      v = oy + dy * distance
    if (contourDepth(p, c, u, v) === depth) return { distance, x: u, y: v }
  }
}
