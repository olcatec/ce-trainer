/** 冠動脈造影で、モデルの末端の切断面を見せずに細い枝へ移行させる。 */
import { SEGMENT_LABELS } from '@/sim/cath/coronaryCore'
import type { LesionSpec } from '@/sim/cath/lesionSpec'
import { segmentRuns, type TestTree } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

type _Cine = TestTree & { terminalOrigins?: ReadonlyMap<number, number> }

/** 拡張末期の中心線に沿って、直前の点からの長さを求める(mm)。 */
function _step(base: Float32Array, i: number): number {
  const b = i * POINT_STRIDE
  const a = b - POINT_STRIDE
  return Math.hypot(base[b]! - base[a]!, base[b + 1]! - base[a + 1]!, base[b + 2]! - base[a + 2]!)
}

/** コアと同じく最初に現れる区域の中で病変の位置を求め、病変の先まで元の径を保つ。 */
function _protectLesion(
  tree: TestTree,
  lesion: LesionSpec,
  runs: Map<number, number[]>,
  keep: Uint8Array
): void {
  const code = SEGMENT_LABELS.findIndex(label => label === lesion.segment)
  const run = runs.get(code)
  if (!run?.length) return
  const center = run[Math.round(((run.length - 1) * lesion.position_pct) / 100)]!
  const branch = tree.branches.find(b => center >= b.first && center < b.first + b.count)
  if (!branch) return
  const end = branch.first + branch.count - 1
  let i = center
  // 末端ぎりぎりに置いた場合も、狭窄の中心より先だけで細める。
  // 病変の半長と、その先の比較用の 3 mm。
  let remaining = lesion.length_dmm / 20 + 3
  while (i < end - 2 && remaining > 0) remaining -= _step(tree.base, ++i)
  keep[i] = 1
}

/**
 * 透視用の半径・順行性と側副血行の濃さだけを一度調整する。
 * 分岐・延長の接続部には手を加えない。元の木や到達時間は変更しない。
 */
export function taperArterialTips(
  tree: _Cine,
  branchOrigins: Int32Array,
  lesions: readonly LesionSpec[]
): TestTree {
  const keep = new Uint8Array(tree.points)
  for (const origin of branchOrigins) if (origin >= 0) keep[origin] = 1
  tree.terminalOrigins?.forEach(origin => (keep[origin] = 1))
  if (lesions.length) {
    const runs = segmentRuns(tree)
    for (const lesion of lesions) _protectLesion(tree, lesion, runs, keep)
  }
  const base = tree.base.slice()
  const density = tree.density.slice()
  const cross = tree.cross.slice()
  for (const { first, count } of tree.branches) {
    const end = first + count - 1
    if (count < 2 || keep[end]) continue
    // 太い幹は長めに、すでに細くなった小枝は短めに。最後の分岐より先に収める。
    const lengthMm = Math.min(15, 3 + 14 * base[end * POINT_STRIDE + 3]!)
    let span = 0
    let start = end
    while (start > first && !keep[start] && span < lengthMm) {
      // 病変の遠位で径が戻る区間にかけない。
      const r = start * POINT_STRIDE + 3
      if (start <= end - 2 && base[r]! > base[r - POINT_STRIDE]!) break
      span += _step(base, start)
      start--
    }
    if (span <= 0) continue
    // 幹や枝の漸減は元の木で作る。分岐の直後に残る短い区間には細りを圧縮しない。
    // 追加の径変化は最大20%、実長が短ければ1 mmあたり2%までに抑える。
    const reduction = Math.min(0.2, 0.02 * span)
    let distance = 0
    for (let i = end; i > start; i--) {
      const t = 1 - distance / span
      // 内腔は残したまま、両端で傾きがゼロになるように造影だけを消す。
      base[i * POINT_STRIDE + 3]! *= 1 - reduction * t * t * (2 - t)
      const gain = 1 - t * t * (3 - 2 * t)
      density[i]! *= gain
      cross[i * 2 + 1]! *= gain
      distance += _step(base, i)
    }
  }
  return { ...tree, base, density, cross }
}
