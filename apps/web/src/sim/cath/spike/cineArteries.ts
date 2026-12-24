/** 透視と 3D に共通の末梢枝。元の木は撮影中心・病変・寝台の判定・心陰影の形にそのまま使う。 */
import type { CoronaryTree, TreeSpec } from '@/sim/cath/coronaryCore'
import type { Sphere } from '@/sim/cath/spike/pericardium'
import { createHeartShape, type HeartShape } from '@/sim/cath/spike/heartShape'
import { terminalBranches } from '@/sim/cath/spike/terminalBranches'
import { terminalRadiusMm } from '@/sim/cath/spike/terminalSpace'
import { treeFromCore, type CineTree, type TestTree } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

const _NEVER = 1e9

/** 木の点を、心膜の中に入れる球にする */
export function vesselSpheres(tree: TestTree): Sphere[] {
  const spheres: Sphere[] = []
  for (let i = 0; i < tree.points; i++) {
    const at = i * POINT_STRIDE
    spheres.push({ center: [...tree.base.subarray(at, at + 3)], radius: tree.base[at + 3]! })
  }
  return spheres
}

/** 元の木で心膜を決めた後、内部に収まる枝だけを表示に加える。 */
export function prepareArteries(
  coronary: CoronaryTree,
  spec: TreeSpec,
  aortaRoot: readonly Sphere[]
) {
  const tree = treeFromCore(coronary)
  const contain = [...vesselSpheres(tree), ...aortaRoot]
  const shape = createHeartShape(coronary.heart.frame, coronary.heart.girthMm, contain)
  const cine = cineArteries(tree, coronary.names, shape, spec)
  return { tree, shape, cine }
}

/** 分岐点周囲の到達時間の勾配(ms/mm)。閉塞の反対側から届く流れも別に求める。 */
function _delay(tree: Pick<TestTree, 'base' | 'cross'>, i: number, cross: boolean): number {
  const a = (i - 1) * POINT_STRIDE
  const b = i * POINT_STRIDE
  const p = tree.base
  const distance = Math.hypot(p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!)
  const delta = cross ? tree.cross[2 * i]! - tree.cross[2 * i - 2]! : p[b + 4]! - p[a + 4]!
  return Math.max(0, Math.abs(delta) / Math.max(0.1, distance))
}

function _extend<T extends Float32Array | Uint8Array>(from: T, to: T): T {
  to.set(from)
  return to
}

export function cineArteries(
  tree: TestTree,
  names: string[],
  shape: HeartShape,
  spec: TreeSpec
): CineTree {
  const extra = terminalBranches(tree, names, shape, spec)
  if (!extra.length) return tree
  const count = tree.points + extra.reduce((n, b) => n + b.points.length, 0)
  const base = _extend(tree.base, new Float32Array(count * POINT_STRIDE))
  const cross = _extend(tree.cross, new Float32Array(count * 2))
  const density = _extend(tree.density, new Float32Array(count))
  const side = _extend(tree.side, new Uint8Array(count))
  const segments = _extend(tree.segments, new Uint8Array(count))
  const branches = tree.branches.slice()
  const terminalOrigins = new Map<number, number>()
  // 親を先に書き、新しく生えた枝の途中からの分岐も同じ表で扱う。
  for (const { first, origin, points, radiusMm } of extra) {
    const src = origin * POINT_STRIDE
    let arrival = base[src + 4]!
    let opposite = cross[2 * origin]!
    const directMs = _delay({ base, cross }, origin, false)
    const crossMs = _delay({ base, cross }, origin, true)
    terminalOrigins.set(first, origin)
    branches.push({ first, count: points.length })
    for (const [k, point] of points.entries()) {
      const index = first + k
      const t = k / (points.length - 1)
      const radius = terminalRadiusMm(radiusMm, t)
      if (k > 0) {
        // コアの流速と同じく、半径に比例。親より早く到達させず、届かない経路は開けない。
        const step =
          point.distanceTo(points[k - 1]!) * Math.max(1, base[src + 3]! / Math.max(radius, 0.12))
        arrival = Math.min(_NEVER, arrival + step * directMs)
        opposite = Math.min(_NEVER, opposite + step * crossMs)
      }
      base.set([point.x, point.y, point.z, radius, arrival], index * POINT_STRIDE)
      cross[2 * index] = opposite
      cross[2 * index + 1] = cross[2 * origin + 1]!
      density[index] = density[origin]!
      side[index] = side[origin]!
    }
  }
  return { ...tree, terminalOrigins, base, cross, density, side, segments, branches, points: count }
}
