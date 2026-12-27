import { STARTERS } from '@/sim/cleaning/lineup'
import type { Device } from '@/sim/cleaning/devices'
import { categoryOf } from '@/sim/cleaning/categories'

export type RushItem = { device: Device; unit: number }
const _key = 'cet:cleaning:rush-lineup:v1'

// 途中の台を先頭へ移すため、従来の種・位置・台数に並べ替え後の順と開始履歴を加える。
export function readRush(draw: number, pool: RushItem[]) {
  const recent: Device[] = []
  const fresh = { seed: draw >>> 0, offset: 0, order: undefined, recent }
  try {
    const data: unknown = JSON.parse(localStorage.getItem(_key) ?? 'null')
    if (!Array.isArray(data) || data[2] !== pool.length) return fresh
    const [seed, offset, , order, history]: unknown[] = data
    if (
      typeof seed !== 'number' ||
      seed !== seed >>> 0 ||
      typeof offset !== 'number' ||
      !Number.isInteger(offset) ||
      offset < 0 ||
      offset >= pool.length
    )
      return fresh
    if (data.length === 3) return { ...fresh, seed, offset }
    if (
      !Array.isArray(order) ||
      order.length !== pool.length ||
      new Set(order).size !== pool.length ||
      !order.every(
        (i: unknown) => typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < pool.length
      )
    )
      return fresh
    if (Array.isArray(history))
      for (const item of history.slice(0, STARTERS.length - 1)) {
        const id = STARTERS.find(d => d === item)
        if (id) recent.push(id)
      }
    return { seed, offset, order: order.map((i: number) => pool[i]!), recent }
  } catch {
    return fresh
  }
}

export function saveRushOrder(
  pool: RushItem[],
  round: { seed: number; order: RushItem[] },
  offset: number,
  recent: Device[]
) {
  try {
    localStorage.setItem(
      _key,
      JSON.stringify([
        round.seed,
        offset,
        pool.length,
        round.order.map(item => pool.indexOf(item)),
        recent
      ])
    )
  } catch {
    /* この画面の出題順は維持する。 */
  }
}

// まだ出ていない定番機器を繰り上げる。前回と異なる候補がない場合は1台追加する。
export function promoteStarter(order: RushItem[], offset: number, recent: Device[]) {
  const remaining = order.slice(offset)
  const candidates = remaining.filter(item => STARTERS.includes(item.device))
  const fresh = ({ device }: RushItem) => !recent.includes(device)
  const next = remaining[0]!
  const selected =
    candidates.find(
      item => fresh(item) && (item === next || categoryOf(item.device) !== categoryOf(next.device))
    ) ??
    candidates.find(fresh) ??
    candidates.find(item => item.device !== recent[0]) ??
    order.find(
      item => STARTERS.includes(item.device) && fresh(item) && item.device !== next.device
    ) ??
    order.find(item => STARTERS.includes(item.device) && item.device !== recent[0])!
  const index = order.indexOf(selected, offset)
  if (index < 0) return selected
  order.splice(index, 1)
  order.splice(offset, 0, selected)
}
