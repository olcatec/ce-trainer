import { SURFACE_DEVICES } from '@/sim/cleaning/surfaces'
import { balanceRush, rushSize } from '@/sim/cleaning/rushBalance'
import type { Device } from '@/sim/cleaning/devices'
import { categoryOf } from '@/sim/cleaning/categories'
import { STARTERS, shuffle } from '@/sim/cleaning/lineup'
import { UNITS } from '@/sim/cleaning/units'
import { readRush, saveRushOrder, promoteStarter, type RushItem } from '@/sim/cleaning/rushStart'

const _pool = SURFACE_DEVICES.flatMap(device =>
  (UNITS[device] ?? [device]).map((_, unit) => ({ device, unit }))
)
export const RUSH_SIZE = _pool.length

// 全個体を一度ずつ出す。同じ機種の別個体も離し、分野が続かない候補を優先。
function _order(draw: number, opening = false) {
  const rest = [..._pool]
  shuffle(rest, draw)
  if (opening) promoteStarter(rest, 0, [])
  const order: typeof rest = []
  while (rest.length) {
    const last = order.at(-1)
    const recent = order.slice(-8)
    const fresh = ({ device }: { device: Device }) => !recent.some(item => item.device === device)
    const i = rest.findIndex(
      item => fresh(item) && (!last || categoryOf(item.device) !== categoryOf(last.device))
    )
    if (i >= 0) {
      order.push(...rest.splice(i, 1))
      continue
    }
    // 終盤に同じ分野だけが残ったら、既に並べた別分野の間に挟む。
    const item = rest.shift()!
    const category = categoryOf(item.device)
    const gap = order.findIndex(
      (before, n) =>
        n > 0 &&
        categoryOf(before.device) !== category &&
        categoryOf(order[n - 1]!.device) !== category &&
        !order.slice(Math.max(0, n - 8), n + 8).some(other => other.device === item.device)
    )
    order.splice(gap < 0 ? order.length : gap, 0, item)
  }
  balanceRush(order, opening ? 1 : 0, opening ? 2 : 0)
  return order
}

// 先頭は開始前から表示中の定番機器。続きはサーバー発行の種で固定する。
export function rankedOrder(draw: number, first: string, unit: number) {
  const order = _order(draw)
  const i = order.findIndex(
    item => item.device === first && item.unit === unit && STARTERS.includes(item.device)
  )
  if (i < 0) return
  order.unshift(...order.splice(i, 1))
  balanceRush(order, 1, 2)
  return order
}

export function rushQueue(draw: number) {
  const { seed, offset, order, recent } = readRush(draw, _pool)
  let extra: RushItem | undefined
  let cursor = offset,
    start = offset
  const rounds = [{ seed, order: order ?? _order(seed, offset === 0) }]
  function cycle(position: number) {
    const n = Math.floor(position / RUSH_SIZE)
    while (rounds.length <= n) {
      const prev = rounds.at(-1)!
      let next = prev.seed
      const tail = prev.order.slice(-Math.min(8, Math.floor(RUSH_SIZE / 2)))
      for (let i = 0; i < 12; i++) {
        next = (next + 0x9e3779b9) >>> 0
        const order = _order(next)
        const first = order[0]!.device
        const repeats = tail.some((item, j) =>
          order.slice(0, j + 1).some(other => item.device === other.device)
        )
        const hardPair = rushSize(tail.at(-1)!).level === 3 && rushSize(order[0]!).level === 3
        if (
          i < 11 &&
          (repeats || hardPair || categoryOf(first) === categoryOf(tail.at(-1)!.device))
        )
          continue
        rounds.push({ seed: next, order })
        break
      }
    }
    return rounds[n]!
  }
  function at(step: number) {
    if (extra && !step) return extra
    const position = start + step - Number(!!extra)
    return cycle(position).order[position % RUSH_SIZE]!
  }
  return {
    start() {
      rounds.splice(0, Math.floor(cursor / RUSH_SIZE))
      cursor %= RUSH_SIZE
      start = cursor
      extra = promoteStarter(rounds[0]!.order, start, recent)
      balanceRush(rounds[0]!.order, start + Number(!extra), 2)
      rounds.length = 1
    },
    at,
    shown(step: number) {
      if (step === 0) {
        recent.unshift(at(0).device)
        recent.length = Math.min(STARTERS.length - 1, recent.length)
      }
      cursor = start + step + 1 - Number(!!extra)
      saveRushOrder(_pool, cycle(cursor), cursor % RUSH_SIZE, recent)
    }
  }
}
