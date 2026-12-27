import type { Board } from '@/sim/cleaning/board'
import { rankedOrder } from '@/sim/cleaning/rushQueue'
import { RUSH_MS } from '@/sim/cleaning/rush'
import type { RushItem } from '@/sim/cleaning/rushStart'

type Trace = RushItem & { inputs: number[] }

// 操作はこのラッシュのメモリだけに保持する。未参加時は本人の同意まで送らない。
export function rankTrace(remaining: () => number, start: () => void, eligible: () => boolean) {
  let order: RushItem[] | undefined
  const rows: Trace[] = []
  let samples = 0
  let opening = true
  function assign(draw?: number) {
    const first = rows[0]
    order = first && draw !== undefined ? rankedOrder(draw, first.device, first.unit) : undefined
    return !!order && rows.every((r, i) => matches(r, i))
  }
  function matches(row: Trace, step: number) {
    const item = order?.[step]
    return item?.device === row.device && item.unit === row.unit
  }
  function observe(board: Board) {
    const row: Trace = { device: board.device, unit: board.unit, inputs: [] }
    rows.push(row)
    let ended = false
    board.trace = (index, worked) => {
      if (opening && worked) {
        opening = false
        start()
      }
      if (!eligible() || !remaining() || ended || samples >= 24001) return
      if (index === -1 && (!row.inputs.length || row.inputs.at(-1) === -1)) return
      if (row.inputs.at(-1) === index) return
      samples++
      row.inputs.push(RUSH_MS - remaining(), index)
      if (worked && board.cleared) ended = true
    }
  }
  return {
    rows,
    observe,
    assign,
    at: (step: number) => order?.[step],
    opening: () => opening,
    valid: () => samples <= 24000 && !!order && rows.every(matches)
  }
}
