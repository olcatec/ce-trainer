import { viewFor } from '@/sim/cleaning/exterior'
import { CLOTH_UNITS, standardRadius } from '@/sim/cleaning/part'
import { wipeRadius } from '@/sim/cleaning/devices'
import { categoryOf } from '@/sim/cleaning/categories'
import type { RushItem } from '@/sim/cleaning/rushStart'

// 正面の短辺を何列で拭けるか。大判クロスの直径を基準にし、向きには依存しない。
export function rushSize({ device, unit }: RushItem) {
  const panels = viewFor(device, unit).panels
  const front = panels[0]!
  const span = Math.round(Math.min(front.width, front.height) * CLOTH_UNITS)
  const base = standardRadius(panels)
  const width = 2 * wipeRadius(2, 1, false, false)
  const diameter = width * base
  const level = span * 10 <= diameter * 2 ? 1 : span * 10 <= diameter * 3 ? 2 : 3
  // 広い正面だけを補正。短辺の約1/3を上限に、布幅は最大1.5倍。
  const radius =
    level === 3 ? Math.min(Math.round(base * 1.5), Math.round((span * 10) / (width * 3))) : base
  return { level, radius }
}

// 未出題の範囲内で入れ替える。分野の連続と同一機種の近接を新たに作らない。
export function balanceRush(order: RushItem[], start: number, opening: number) {
  const levels = order.map(item => rushSize(item).level)
  function fits(i: number) {
    const cur = order[i]!
    for (const d of [-1, 1]) {
      const near = order[i + d]
      if (!near) continue
      if (categoryOf(cur.device) === categoryOf(near.device)) return false
      if (levels[i] === 3 && levels[i + d] === 3) return false
    }
    for (let n = Math.max(0, i - 8); n <= Math.min(order.length - 1, i + 8); n++)
      if (i !== n && order[n]!.device === cur.device) return false
    return true
  }
  function swap(i: number, j: number) {
    const item = order[i]!,
      level = levels[i]!
    order[i] = order[j]!
    levels[i] = levels[j]!
    order[j] = item
    levels[j] = level
  }
  for (let i = start; i < order.length; i++) {
    const early = i < start + opening
    if (early ? levels[i] === 1 : levels[i] !== 3 || levels[i - 1] !== 3) continue
    for (let step = 1; step < order.length - start; step++) {
      const j = start + ((i - start + step) % (order.length - start))
      if (j < start + opening || levels[j]! >= levels[i]!) continue
      swap(i, j)
      if (fits(i) && fits(j)) break
      swap(i, j)
    }
  }
}
