/** 心外膜の小枝から出る短い末梢枝。拡張末期の座標で 1 回だけ作る。 */
import { Vector3 } from 'three'
import { SEGMENT_LABELS, type TreeSpec } from '@/sim/cath/coronaryCore'
import { seededRandom, SpatialHash } from '@/sim/cath/anatomy/treeTools'
import type { HeartShape } from '@/sim/cath/spike/heartShape'
import type { TestTree } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

export interface TerminalBranch {
  /** 親枝上の分岐点。順行性・側副の造影の起点にも使う。 */
  origin: number
  points: Vector3[]
  radiusMm: number
}

function _point(tree: TestTree, index: number) {
  return new Vector3().fromArray(tree.base, index * POINT_STRIDE)
}

/** 中心線どうしの近接を避ける。親への接合部だけは親枝と重なってよい。 */
function _space(tree: TestTree) {
  const grid = new SpatialHash(4)
  const parent = new Int32Array(tree.points)
  for (const { first, count } of tree.branches) parent.fill(first, first, first + count)
  const centers: Vector3[] = []
  const radii: number[] = []
  function insert(p: Vector3, radius: number) {
    grid.add(centers.length, p.x, p.y, p.z)
    centers.push(p)
    radii.push(radius)
  }
  for (let i = 0; i < tree.points; i++) insert(_point(tree, i), tree.base[i * POINT_STRIDE + 3]!)
  function clear(p: Vector3, origin: number, step: number) {
    let ok = true
    grid.near(p.x, p.y, p.z, i => {
      if (step <= 2 && parent[i] === parent[origin] && Math.abs(i - origin) <= 3) return
      if (p.distanceToSquared(centers[i]!) < (radii[i]! + 0.88) ** 2) ok = false
    })
    return ok
  }
  return { clear, insert }
}

function _sprout(
  tree: TestTree,
  shape: HeartShape,
  origin: number,
  kind: 'tip' | 'twig' | 'twig2',
  next: () => number,
  space: ReturnType<typeof _space>
): TerminalBranch | null {
  const start = _point(tree, origin)
  const r = tree.base[origin * POINT_STRIDE + 3]!
  const tip = kind === 'tip'
  const radiusMm = tip ? r : Math.min(0.22, r * (0.68 + 0.13 * next()))
  const tangent = _point(tree, origin + (tip ? 0 : 2))
    .sub(_point(tree, origin - 2))
    .normalize()
  // 短軸方向と長軸方向の接線から求めた法線で、親と同じ面に沿って分岐させる。
  const { h, psi } = shape.basis.toLocal(start.toArray())
  if (h < 0.05 || h > 1.15) return null
  const at = (z: number, angle: number) => new Vector3(...shape.point(z, angle))
  const normal = at(h + 0.025, psi)
    .sub(at(h - 0.025, psi))
    .cross(at(h, psi + 3).sub(at(h, psi - 3)))
    .normalize()
  const side = normal.clone().cross(tangent).normalize()
  if (side.lengthSq() < 0.9 || tangent.lengthSq() < 0.9) return null
  const open = tip ? 0 : ((32 + 27 * next()) * Math.PI) / 180
  const bend = tip ? 0.28 + 0.45 * next() : (next() - 0.5) * 0.82
  const steps = Math.round(kind === 'twig2' ? 5 + 4 * next() : 7 + 6 * next())
  const sign = next() < 0.5 ? -1 : 1
  let best: Vector3[] = []
  for (const direction of [sign, -sign]) {
    const path = [start]
    for (let i = 1; i <= steps; i++) {
      const t = (i - 1) / (steps - 1)
      const angle = direction * (open + bend * t - 0.17 * Math.sin(2 * Math.PI * t))
      const p = path[i - 1]!.clone()
        .addScaledVector(tangent, Math.cos(angle))
        .addScaledVector(side, Math.sin(angle))
      if (!shape.contains(p.toArray(), radiusMm) || !space.clear(p, origin, i)) break
      path.push(p)
    }
    if (path.length > best.length) best = path
    if (path.length > steps) break
  }
  if (best.length < 6) return null
  for (const p of best) space.insert(p, radiusMm)
  return { origin, points: best, radiusMm }
}

export function terminalBranches(
  tree: TestTree,
  names: string[],
  shape: HeartShape,
  spec: TreeSpec
) {
  const result: TerminalBranch[] = []
  if (spec.twigs_pct === 0) return result
  const space = _space(tree)
  for (const [b, { first, count }] of tree.branches.entries()) {
    const name = names[b]!
    const next = seededRandom(spec.seed ^ Math.imul(first + 1, 0x91e10da5))
    let origin: number
    let kind: 'tip' | 'twig' | 'twig2'
    if (name === 'twig' || name === 'twig2') {
      kind = name
      if (count < (name === 'twig2' ? 9 : 16)) continue
      const fraction = name === 'twig2' ? 0.33 + 0.18 * next() : 0.63 + 0.19 * next()
      origin = first + Math.round(fraction * (count - 1))
      if (tree.base[origin * POINT_STRIDE + 3]! < (name === 'twig2' ? 0.17 : 0.2)) continue
    } else {
      // 終点で急に途切れる側枝にだけ、番号の無い細い続きの部分を作る。
      // 前下行枝・後下行枝の到達範囲や、病変のある末端には手を加えない。
      if (!/^(D[123]|M[123]|RM|RI|RP|RPL3|CP|CI)$/.test(name) || count < 10) continue
      kind = 'tip'
      origin = first + count - 1
      const label = SEGMENT_LABELS[tree.segments[origin]!]
      if (label && spec.lesions.some(l => l.segment === label)) continue
      const r = tree.base[origin * POINT_STRIDE + 3]!
      if (r < 0.2 || r > 0.55) continue
    }
    const sprout = _sprout(tree, shape, origin, kind, next, space)
    if (sprout) result.push(sprout)
  }
  return result
}
