/** 心外膜の小枝から出る短い末梢枝。拡張末期の座標で 1 回だけ作る。 */
import { MathUtils, Vector3 } from 'three'
import { SEGMENT_LABELS, type TreeSpec } from '@/sim/cath/coronaryCore'
import { seededRandom } from '@/sim/cath/anatomy/treeTools'
import { distalSites } from '@/sim/cath/spike/distalSites'
import type { HeartShape } from '@/sim/cath/spike/heartShape'
import { terminalSpace } from '@/sim/cath/spike/terminalSpace'
import type { TestTree } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

export interface TerminalBranch {
  first: number
  /** 親枝上の分岐点。順行性・側副の造影の起点にも使う。 */
  origin: number
  points: Vector3[]
  radiusMm: number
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
  shape: HeartShape,
  origin: number,
  kind: 'tip' | 'twig' | 'twig2' | 'distal',
  next: () => number,
  space: ReturnType<typeof terminalSpace>,
  remainingMm = 0
): TerminalBranch | null {
  const start = space.points[origin]!
  const r = space.radii[origin]!
  const tip = kind === 'tip'
  const radiusMm = tip
    ? r
    : kind === 'distal'
      ? Math.min(0.46, r * (0.46 + 0.28 * next()))
      : Math.min(0.3, r * (0.68 + 0.16 * next()))
  if (!space.clear(start, origin, 0, radiusMm)) return null
  const tangent = space.points[origin + (tip ? 0 : 2)]!.clone()
    .sub(space.points[origin - 2]!)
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
  const steps = Math.round(
    kind === 'distal'
      ? Math.min(27, 7 + remainingMm * (0.35 + 0.65 * next()), 10 + radiusMm * 40)
      : kind === 'twig2'
        ? 5 + 6 * next()
        : 7 + 9 * next()
  )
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
  if (best.length < 6 || (kind === 'distal' && best.length < 9)) return null
  return { first: space.add(best, radiusMm), origin, points: best, radiusMm }
}

export function terminalBranches(
  tree: TestTree,
  names: string[],
  shape: HeartShape,
  spec: TreeSpec
) {
  const result: TerminalBranch[] = []
  if (spec.twigs_pct === 0) return result
  const space = terminalSpace(tree)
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
      const sprout = _sprout(shape, at, kind, next, space)
      if (sprout) {
        result.push(sprout)
        break
      }
    }
  }
  // 元の枝の続きと小枝を先に確保し、空いている所だけに長さの異なる娘枝を足す。
  for (const { origin, remainingMm, next } of distalSites(tree, names, spec)) {
    const branch = _sprout(shape, origin, 'distal', next, space, remainingMm)
    if (branch) result.push(branch)
  }
  // 長く伸びた娘枝の一部をさらに二分する。今回加えた子からは再分岐させない。
  for (const { first, points, radiusMm } of result.slice()) {
    if (points.length < 14 || radiusMm < 0.31) continue
    const next = seededRandom(spec.seed ^ Math.imul(first + 1, 0x6ff7c385))
    if (next() * 100 >= spec.twigs_pct) continue
    const at = first + Math.round((points.length - 1) * (0.33 + 0.22 * next()))
    const fork = _sprout(shape, at, 'twig', next, space)
    if (fork) result.push(fork)
  }
  return result
}
