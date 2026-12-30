// Functions の検証用エントリ。ブラウザと同じ順序・格子・布幅・清拭コアを使う。
import { initSync, Surface } from '@/wasm/sim-cleaning/sim_cleaning'
import { panelMask } from '@/sim/cleaning/faces'
import { viewFor } from '@/sim/cleaning/exterior'
import { wipeRadius } from '@/sim/cleaning/devices'
import { cellRadius, CLOTH_UNITS } from '@/sim/cleaning/part'
import { rushSize } from '@/sim/cleaning/rushBalance'
import { rankedOrder, RUSH_SIZE } from '@/sim/cleaning/rushQueue'
import type { RushItem } from '@/sim/cleaning/rushStart'
import { coverage } from '@/sim/cleaning/gamification'
import { RUSH_MS, RUSH_VERSION, rushPoints } from '@/sim/cleaning/rushScore'

export { RUSH_VERSION }

export function initialize(module: Uint8Array<ArrayBuffer>) {
  if (RUSH_SIZE !== 107) throw Error('清拭の外形データが不足しています')
  initSync({ module })
}

function _surface(item: RushItem) {
  const front = viewFor(item.device, item.unit).panels[0]!
  const { width, height, cells } = panelMask(front)
  const span = Math.round(CLOTH_UNITS * Math.max(front.width, front.height))
  const radius = cellRadius(
    rushSize(item).radius * wipeRadius(2, 1, false, false),
    width,
    height,
    span
  )
  // ラッシュではすべて1層。色や濃淡は判定に影響しない。
  const surface = new Surface(
    width,
    height,
    cells,
    cells.map(c => Number(!!c))
  )
  return { surface, radius, width, height }
}

function _object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function replay(draw: number, data: unknown) {
  if (!_object(data) || data.version !== RUSH_VERSION || !Array.isArray(data.rows)) return
  const rows: unknown[] = data.rows
  const first = rows[0]
  if (
    !rows.length ||
    rows.length > RUSH_SIZE ||
    !_object(first) ||
    typeof first.device !== 'string' ||
    typeof first.unit !== 'number'
  )
    return
  const order = rankedOrder(draw, first.device, first.unit)
  if (!order) return
  let previous = 0,
    samples = 0,
    segments = 0,
    lastFinish = -1,
    started = false
  const metrics: {
    device: string
    unit: number
    total: number
    remaining: number
    endMs: number
  }[] = []
  for (const [i, row] of rows.entries()) {
    const item = order[i]!
    if (
      !_object(row) ||
      row.device !== item.device ||
      row.unit !== item.unit ||
      !Array.isArray(row.inputs)
    )
      return
    const inputs: unknown[] = row.inputs
    samples += inputs.length / 2
    if (inputs.length % 2 || samples > 24000) return
    const { surface, radius, width, height } = _surface(item)
    const total = surface.remaining()
    let x = -1,
      y = -1
    try {
      for (let j = 0; j < inputs.length; j += 2) {
        const at = inputs[j],
          n = inputs[j + 1]
        if (
          typeof at !== 'number' ||
          !Number.isInteger(at) ||
          at < previous ||
          at >= RUSH_MS ||
          typeof n !== 'number' ||
          !Number.isInteger(n) ||
          n < -1 ||
          n >= width * height ||
          !surface.remaining()
        )
          return
        previous = at
        if (n === -1) {
          surface.lift()
          x = -1
          continue
        }
        const u = n % width,
          v = Math.floor(n / width)
        segments += x < 0 ? 1 : Math.max(1, Math.abs(u - x), Math.abs(v - y))
        if (segments > 180000) return
        x = u
        y = v
        if (surface.wipe(u, v, radius, 1) && !started) {
          if (at !== 0) return
          started = true
        }
      }
      const remaining = surface.remaining()
      const final = i === rows.length - 1
      if (!started || (final ? remaining === 0 : remaining > 0)) return
      if (!final) {
        if (lastFinish >= 0 && previous - lastFinish < 150) return
        lastFinish = previous
      }
      metrics.push({ ...item, total, remaining, endMs: final ? RUSH_MS : previous })
    } finally {
      surface.free()
    }
  }
  const completed = metrics.length - 1
  const rate = coverage(metrics[completed]!)
  const points = rushPoints(completed, rate)
  if (points !== data.points || points <= 0) return
  return { version: RUSH_VERSION, completed, rate, points, metrics }
}
