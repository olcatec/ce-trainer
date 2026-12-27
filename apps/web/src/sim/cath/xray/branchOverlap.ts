/** 分岐部の造影を二重に足さないための、子枝の区間と親枝の対応。 */
import type { TestTree } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

export interface BranchOverlap {
  /** 描画する子枝の区間番号。残りは親枝の点番号。 */
  segment: number
  lo: number
  hi: number
}

/** 拡張末期に一度選ぶ。接続を持たない血管は、投影で重なっても対象にしない。 */
export function branchOverlaps(
  tree: Pick<TestTree, 'base' | 'branches'> & { terminalOrigins?: ReadonlyMap<number, number> },
  origins: Int32Array
): BranchOverlap[] {
  const { base, branches } = tree
  const radius = (i: number) => base[i * POINT_STRIDE + 3]!
  const result: BranchOverlap[] = []
  let offset = 0
  for (const [index, child] of branches.entries()) {
    const start = offset
    offset += Math.max(0, child.count - 1)
    const at = origins[index] ?? tree.terminalOrigins?.get(child.first) ?? -1
    if (at < 0) continue
    const parent = branches.find(b => b.first <= at && at < b.first + b.count)
    if (!parent || parent.count < 2) continue
    const end = parent.first + parent.count - 1
    // 親と端同士で連なる延長部には、分岐の補正をかけない。
    if (at === end) continue
    const reach = Math.ceil(4 * radius(at) + 2)
    const first = Math.max(parent.first, at - reach)
    const last = Math.min(end, at + reach)
    for (let k = 0; k < Math.min(child.count - 1, reach); k++) {
      const i = child.first + k
      const a = i * POINT_STRIDE
      const mid = (j: number) => (base[a + j]! + base[a + POINT_STRIDE + j]!) / 2
      const x = mid(0),
        y = mid(1),
        z = mid(2)
      let center = at
      let nearest = Infinity
      for (let j = first; j <= last; j++) {
        const p = j * POINT_STRIDE
        const d = (x - base[p]!) ** 2 + (y - base[p + 1]!) ** 2 + (z - base[p + 2]!) ** 2
        if (d < nearest) {
          center = j
          nearest = d
        }
      }
      const r = Math.max(radius(i), radius(i + 1))
      // 点間隔(約 1 mm)と拍動でのずれを含める。一度離れたらその先の交差は除外。
      if (nearest > (radius(center) + r + 1) ** 2) break
      const span = Math.ceil(r + 1)
      result.push({
        segment: start + k,
        lo: Math.max(parent.first, center - span),
        hi: Math.min(end, center + span)
      })
    }
  }
  return result
}
