import { traceContour } from '@/sim/cleaning/contour'
import { canReachPost } from '@/sim/cleaning/posts'
import type { Ray } from 'three'
import { canReachGrip } from '@/sim/cleaning/grip'
import { GRID, narrowEdge, NORMALS, type Panel } from '@/sim/cleaning/faces'

export interface Contact {
  index: number
  x: number
  y: number
}

// 取っ手・縁はX軸に沿う円柱の手前の交点を使い、円周に沿った長さを格子の縦座標にする。
function _curve(ray: Ray, p: Panel, radius: number) {
  const { origin: o, direction: d } = ray
  const y = o.y - p.z,
    z = o.z + p.y
  const a = d.y * d.y + d.z * d.z
  if (a < 0.01) return
  const cross = y * d.z - z * d.y
  const disc = a * radius * radius - cross * cross
  if (disc < 0) return
  const distance = -(y * d.y + z * d.z + Math.sqrt(disc)) / a
  // 下から筐体越しに触れたり、真横から取っ手の支柱を貫通したりしない。
  if (p.underside && !canReachGrip(-d.y, -d.z)) return
  const angle = Math.atan2(z + distance * d.z, y + distance * d.y)
  const arc = ((p.angle ?? 0) - angle) * radius
  if (Math.abs(arc) > p.height / 2 + (p.material === 'grip' ? 0 : 1)) return
  return { distance, x: o.x + distance * d.x, y: p.y + arc }
}
// 縦の支柱は最初に当たる円弧だけに触れる。奥の支柱面へ入力を移さない。
function _post(ray: Ray, p: Panel, r: number) {
  const { origin: o, direction: d } = ray
  const sign = p.face === 'front' ? 1 : -1
  if (!canReachPost(p, -d.z)) return
  const x = o.x * sign - p.x,
    z = o.z * sign - p.z,
    dx = d.x * sign,
    dz = d.z * sign
  const a = dx * dx + dz * dz,
    cross = x * dz - z * dx
  const disc = a * r * r - cross * cross
  if (disc < 0) return
  const distance = -(x * dx + z * dz + Math.sqrt(disc)) / a
  const arc = Math.atan2(x + distance * dx, z + distance * dz) * r
  const y = o.y + distance * d.y
  if (Math.abs(arc) > p.width / 2 + 0.5 || Math.abs(y - p.y) > p.height / 2 + 0.5) return
  return { distance, x: p.x + arc, y }
}

function _intersect(ray: Ray, p: Panel) {
  const { origin: o, direction: d } = ray
  if (p.contour) return traceContour(ray, p, p.contour, ...NORMALS[p.face])
  if (p.postRadius) return _post(ray, p, p.postRadius)
  if (p.radius) return _curve(ray, p, p.radius)
  if (p.face === 'top') {
    if (d.y > -0.1) return
    const distance = (p.z - o.y) / d.y
    return { distance, x: o.x + distance * d.x, y: -o.z - distance * d.z }
  }
  const [nx, nz] = NORMALS[p.face]
  const dot = d.x * nx + d.z * nz
  if (dot > -0.12) return
  // 正面の出っ張ったボタンやダイヤルは、斜め視点でも天面を優先する。
  if (p.controls)
    for (const [cx, cy, r, h] of p.controls) {
      if (!h) continue
      const distance = (p.z + h - o.z) / d.z
      const x = o.x + distance * d.x,
        y = o.y + distance * d.y
      if (distance >= 0 && (x - cx) ** 2 + (y - cy) ** 2 <= r * r) return { distance, x, y }
    }
  const distance = (p.z - o.x * nx - o.z * nz) / dot
  return {
    distance,
    x: (o.x + distance * d.x) * nz - (o.z + distance * d.z) * nx,
    y: o.y + distance * d.y
  }
}

/** 光線は機器のローカル座標。斜めから見える複数区画のうち布が触れる手前の区画を返す。 */
export function contact(ray: Ray, panels: readonly Panel[]): Contact | undefined {
  let hit: Contact | undefined
  let nearest = Infinity,
    margin = Infinity
  for (const [index, p] of panels.entries()) {
    const point = _intersect(ray, p)
    if (!point || point.distance < 0) continue
    const { distance, x, y } = point
    // 区画内の接触を縁の補助より優先し、角の片方から反対側に跡を移さない。
    const gap = Math.max(0, Math.abs(x - p.x) - p.width / 2, Math.abs(y - p.y) - p.height / 2)
    if (
      gap > (Math.max(p.width, p.height) * (10 + narrowEdge(p))) / GRID ||
      gap > margin ||
      (gap === margin && distance >= nearest)
    )
      continue
    nearest = distance
    margin = gap
    hit = { index, x, y }
  }
  return hit
}
