/** 造影柱が太く濃いほど、透視での濃さの増え方を緩める。造影の時間経過は変えない。 */
import { arterialStepMm, type CineTree } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

/** 表示用の等価厚（mm）。主要な血管を追いやすいよう、太い造影柱の濃さを残す。 */
const _LEFT_MM = 1.05
const _RIGHT_MM = 1.45

/**
 * 同じ枝の先で径が回復する局所的な狭まりを埋め、補正だけに使う基準径を求める。
 * 狭窄部の実径で補正を弱めると、内腔が細くなっても造影が濃く残ってしまう。
 */
function _referenceDiameter(tree: CineTree): Float32Array {
  const diameter = new Float32Array(tree.points)
  for (const { first, count } of tree.branches) {
    const end = first + count
    let downstream = 0
    for (let i = end - 1; i >= first; i--) {
      const d = 2 * tree.base[i * POINT_STRIDE + 3]!
      downstream = Math.max(downstream, d)
      diameter[i] = downstream
    }
    // 径の減少が急な所では近位側からもなだらかにつなぐ。先細りの断端でも補正が急に外れない。
    for (let i = first + 1; i < end; i++) {
      const floor = diameter[i - 1]! - 0.08 * arterialStepMm(tree.base, i)
      diameter[i] = Math.max(diameter[i]!, floor)
    }
  }
  return diameter
}

/** 分岐部の濃淡を連続にし、心筋の染まりや血流に使う木とは別に投影用の濃度を作る。 */
export function arterialProjection(tree: CineTree, branchOrigins: Int32Array) {
  const diameter = _referenceDiameter(tree)
  const gain = new Float32Array(tree.points)
  const density = tree.density.slice()
  const cross = tree.cross.slice()
  for (const [b, { first, count }] of tree.branches.entries()) {
    const parent = branchOrigins[b] ?? tree.terminalOrigins?.get(first) ?? -1
    // 付け根で親と同じ係数にする。太い幹から細い枝に移るときは、係数の差が大きいほど
    // 移行を長くして、分岐直後に小枝だけが黒く浮き上がるのを防ぐ。
    const inherited = parent < 0 ? 1 : gain[parent]!
    let distance = 0
    for (let i = first; i < first + count; i++) {
      if (i > first) distance += arterialStepMm(tree.base, i)
      const scale = tree.side[i] === 0 ? _LEFT_MM : _RIGHT_MM
      // 順行性と側副血行のうち濃い方が映る。共通の係数で、両側造影でも強弱を保つ。
      const peak = Math.max(density[i]!, cross[2 * i + 1]!)
      const column = (diameter[i]! * peak) / scale
      const own = 1 / Math.sqrt(Math.sqrt(1 + column ** 4))
      const transitionMm = Math.max(3, 25 * Math.abs(own - inherited))
      const mix = parent < 0 ? 1 : Math.min(1, distance / transitionMm)
      gain[i] = inherited * (1 - mix) + own * mix
      density[i]! *= gain[i]!
      cross[2 * i + 1]! *= gain[i]!
    }
  }
  return { lumen: { ...tree, density, cross }, gain }
}
