import { Line3, Vector3 } from 'three'
import { SpatialHash } from '@/sim/cath/anatomy/treeTools'
import type { TestTree } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

/** 追加する枝の起始からの距離割合 t（0〜1）と半径（mm）。 */
export function terminalRadiusMm(radiusMm: number, t: number) {
  return radiusMm + (0.074 - radiusMm) * t ** 1.5
}

/** 親への接合部を除き、手前の枝・追加済みの末梢枝との間に余白を残す。 */
export function terminalSpace(tree: TestTree) {
  const grid = new SpatialHash(6)
  const parent: number[] = []
  const points: Vector3[] = []
  const radii: number[] = []
  const lines: { line: Line3; radius: number; at: number }[] = []
  const nearest = new Vector3()
  // 追加した枝も透視の点と同じ番号で記録し、その枝からの分岐に使う。
  function insert(first: number, point: Vector3, r: number) {
    const i = points.length
    parent.push(first)
    points.push(point)
    radii.push(r)
    if (i === first) return
    const line = new Line3(points[i - 1], point)
    const center = line.getCenter(nearest)
    grid.add(lines.length, center.x, center.y, center.z)
    lines.push({ line, radius: Math.max(r, radii[i - 1]!), at: i - 1 })
  }
  for (const { first, count } of tree.branches) {
    for (let i = first; i < first + count; i++) {
      const at = i * POINT_STRIDE
      insert(first, new Vector3().fromArray(tree.base, at), tree.base[at + 3]!)
    }
  }
  function add(path: Vector3[], radiusMm: number) {
    const first = points.length
    for (const [i, point] of path.entries())
      insert(first, point, terminalRadiusMm(radiusMm, i / (path.length - 1)))
    return first
  }
  function clear(p: Vector3, origin: number, step: number, radiusMm: number) {
    let ok = true
    grid.near(p.x, p.y, p.z, i => {
      if (!ok) return
      const { line, radius, at } = lines[i]!
      if (step <= 3 && parent[at] === parent[origin] && Math.abs(at - origin) <= 4) return
      // 1 mm刻みの候補の両端を検査。中点で最接近する場合の半歩分も見込む。
      // 収縮で中心線の間隔が縮んでも太い幹に接しないよう、幹の半径に応じて余白を増やす。
      const gapMm = Math.min(1.8, Math.max(1.2, 1 + 0.45 * radius))
      const limit = radius + radiusMm + gapMm
      if (p.distanceToSquared(line.closestPointToPoint(p, true, nearest)) < limit ** 2 + 0.25)
        ok = false
    })
    return ok
  }
  return { clear, add, points, radii }
}
