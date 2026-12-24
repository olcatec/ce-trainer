/** 動脈の中心線に沿った造影の濃淡。表示時に 1 回だけ計算し、流れの時刻は変えない。 */
import type { LesionSpec } from '@/sim/cath/lesionSpec'
import { lesionMargins, taperArterialTips } from '@/sim/cath/spike/arterialTips'
import { arterialStepMm, type CineTree } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

/** 病変の遠位縁から親枝をさかのぼる。保護の境界に濃淡の段差を作らない。 */
function _protectUpstream(tree: CineTree, origins: number[], keep: Uint8Array) {
  for (let b = tree.branches.length - 1; b >= 0; b--) {
    const { first, count } = tree.branches[b]!
    for (let i = first + count - 1; i > first; i--) {
      if (keep[i]) keep[i - 1] = 1
    }
    if (keep[first] && origins[b]! >= 0) keep[origins[b]!] = 1
  }
}

export function cineContrast(
  tree: CineTree,
  branchOrigins: Int32Array,
  lesions: readonly LesionSpec[]
) {
  const keep = lesionMargins(tree, lesions)
  const display = taperArterialTips(tree, branchOrigins, keep)
  const origins = tree.branches.map(
    ({ first }, b) => branchOrigins[b] ?? tree.terminalOrigins?.get(first) ?? -1
  )
  if (lesions.length) _protectUpstream(tree, origins, keep)
  const ends = new Set(tree.branches.map(({ first, count }) => first + count - 1))
  const distance = new Float32Array(tree.points)
  const response = new Float32Array(tree.points)
  for (const [b, { first, count }] of tree.branches.entries()) {
    const parent = origins[b]!
    const r = tree.base[first * POINT_STRIDE + 3]!
    // 太い枝の先が細くなっても濃く戻さないよう、細枝への補正には起始径を使う。
    const continuation = tree.terminalOrigins?.has(first) && ends.has(parent)
    const resolved = continuation ? response[parent]! : 1 / (1 + (0.46 / r) ** 3)
    let along = 0
    for (let i = first; i < first + count; i++) {
      const step = i === first ? 0 : arterialStepMm(tree.base, i)
      along += step
      const previous = i === first ? parent : i - 1
      distance[i] = keep[i] ? 0 : (distance[previous] ?? 0) + step
      // 子の付け根では親と同じ表示係数を使い、3 mm で子の径に応じた値へ移す。
      const mix = parent < 0 ? 1 : Math.min(1, along / 3)
      response[i] = resolved * mix + (response[parent] ?? 0) * (1 - mix)
      // 距離による減衰を最大 75 % とし、すでに薄い造影はより少なく減らす。
      // 元の濃度 c に対して c / (1 + k c) は単調増加し、未到達の経路は 0 のまま。
      const loss = 0.75 * (1 - 1 / (1 + (distance[i]! / 15) ** 1.6)) * response[i]!
      const k = loss / (1 - loss)
      display.density[i]! /= 1 + k * tree.density[i]!
      display.cross[2 * i + 1]! /= 1 + k * tree.cross[2 * i + 1]!
    }
  }
  return display
}
