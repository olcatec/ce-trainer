/** 心外膜の小枝から出る短い末梢枝。拡張末期の座標で 1 回だけ作る。 */
import { Line3, MathUtils, Vector3 } from 'three'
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

/** 親への接合部を除き、手前の枝・追加済みの末梢枝との間に余白を残す。 */
function _space(tree: TestTree) {
  const grid = new SpatialHash(6)
  const parent = new Int32Array(tree.points)
  const lines: { line: Line3; radius: number; at: number }[] = []
  const nearest = new Vector3()
  function insert(a: Vector3, b: Vector3, radius: number, at = -1) {
    const line = new Line3(a, b)
    const center = line.getCenter(nearest)
    grid.add(lines.length, center.x, center.y, center.z)
    lines.push({ line, radius, at })
  }
  for (const { first, count } of tree.branches) {
    parent.fill(first, first, first + count)
    let a = _point(tree, first)
    for (let i = first + 1; i < first + count; i++) {
      const b = _point(tree, i)
      const r = i * POINT_STRIDE + 3
      insert(a, b, Math.max(tree.base[r - POINT_STRIDE]!, tree.base[r]!), i - 1)
      a = b
    }
  }
  function clear(p: Vector3, origin: number, step: number, radiusMm: number) {
    let ok = true
    grid.near(p.x, p.y, p.z, i => {
      if (!ok) return
      const { line, radius, at } = lines[i]!
      if (step <= 3 && at >= 0 && parent[at] === parent[origin] && Math.abs(at - origin) <= 4)
        return
      // 1 mm刻みの候補の両端を検査。中点で最接近する場合の半歩分も見込む。
      // 収縮で中心線の間隔が縮んでも太い幹に接しないよう、幹の半径に応じて余白を増やす。
      const gapMm = Math.min(1.8, Math.max(1.2, 1 + 0.45 * radius))
      const limit = radius + radiusMm + gapMm
      if (p.distanceToSquared(line.closestPointToPoint(p, true, nearest)) < limit ** 2 + 0.25)
        ok = false
    })
    return ok
  }
  return { clear, insert }
}

/** 分岐から先の接線角(rad)。屈曲の位置をずらし、同じ向きに続く弧と反対側へ戻る枝を混ぜる。 */
function _course(tip: boolean, next: () => number) {
  const opening = tip ? 0 : MathUtils.degToRad(31 + 39 * next())
  const first = (tip ? 0.18 : -0.4) + next() * (tip ? 0.54 : 0.86)
  const second =
    first + (next() < 0.68 ? -Math.sign(first) : Math.sign(first)) * (0.2 + 0.62 * next())
  const peak = 0.34 + 0.33 * next()
  return (t: number) =>
    opening +
    first * MathUtils.smoothstep(t, 0, peak) +
    (second - first) * MathUtils.smoothstep(t, peak, 1)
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
  if (!space.clear(start, origin, 0, radiusMm)) return null
  const tangent = _point(tree, origin + (tip ? 0 : 2))
    .sub(_point(tree, origin - 2))
    .normalize()
  // 短軸方向と長軸方向の接線から求めた法線で、親と同じ面に沿って分岐させる。
  const { h, psi, distance } = shape.basis.toLocal(start.toArray())
  if (h < 0.05 || h > 1.15) return null
  const at = (z: number, angle: number) => new Vector3(...shape.point(z, angle))
  const normal = at(h + 0.025, psi)
    .sub(at(h - 0.025, psi))
    .cross(at(h, psi + 3).sub(at(h, psi - 3)))
    .normalize()
  const side = normal.clone().cross(tangent).normalize()
  if (side.lengthSq() < 0.9 || tangent.lengthSq() < 0.9) return null
  // 親の接線を保ちながら、先へ行くほど心臓の丸みに沿わせる。
  const inward = side.clone().cross(tangent)
  const center = new Vector3(...shape.basis.toWorld(h, psi, 0))
  if (inward.dot(center.sub(start)) < 0) inward.negate()
  const curvature = 1 / MathUtils.clamp(distance, 24, 65)
  const heading = _course(tip, next)
  const steps = Math.round(kind === 'twig2' ? 5 + 6 * next() : 7 + 9 * next())
  const sign = next() < 0.5 ? -1 : 1
  let best: Vector3[] = []
  for (const direction of [sign, -sign]) {
    const path = [start]
    for (let i = 1; i <= steps; i++) {
      const t = (i - 1) / (steps - 1)
      const angle = direction * heading(t)
      const tilt = (i - 1) * curvature
      const along = Math.cos(tilt)
      const p = path[i - 1]!.clone()
        .addScaledVector(tangent, along * Math.cos(angle))
        .addScaledVector(side, along * Math.sin(angle))
        .addScaledVector(inward, Math.sin(tilt))
      if (!shape.contains(p.toArray(), radiusMm) || !space.clear(p, origin, i, radiusMm)) break
      path.push(p)
    }
    if (path.length > best.length) best = path
    if (path.length > steps) break
  }
  if (best.length < 6) return null
  for (let i = 1; i < best.length; i++) space.insert(best[i - 1]!, best[i]!, radiusMm)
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
    // 分岐が集中していれば起点を少し移す。側枝の延長は終点に固定する。
    for (const at of kind === 'tip' ? [origin] : [origin, origin - 3, origin + 3]) {
      if (kind !== 'tip') {
        if (at < first + 3 || at > first + count - 3) continue
        if (tree.base[at * POINT_STRIDE + 3]! < (kind === 'twig2' ? 0.17 : 0.2)) continue
      }
      const sprout = _sprout(tree, shape, at, kind, next, space)
      if (sprout) {
        result.push(sprout)
        break
      }
    }
  }
  return result
}
