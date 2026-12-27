import { FOLDED, toolFor, wipeRadius } from '@/sim/cleaning/devices'
import { Surface } from '@/wasm/sim-cleaning/sim_cleaning'
import { panelMask, type Panel } from '@/sim/cleaning/faces'
import { pattern } from '@/sim/cleaning/pattern'
import { huntMask } from '@/sim/cleaning/hunt'
import { treatment, AGENTS, type Soil } from '@/sim/cleaning/soil'
import type { Dirt } from '@/sim/cleaning/dirt'
function _mask(panel: Panel, soil: Soil, seed: number, hunt: boolean) {
  if (hunt) {
    const mask = huntMask(panel, seed)
    return { ...mask, fine: new Uint8Array(mask.cells.length) }
  }
  const mask = panelMask(panel)
  return { ...mask, ...pattern(mask.cells, mask.width, mask.height, soil, seed, mask.fine) }
}

// ゲーム用の目安。標準クロスの直径は40mm相当、清拭対象の長辺の13〜22%に収める。
export const CLOTH_UNITS = 1000
const _standard = 20 * CLOTH_UNITS
/** 格子への換算までモデル座標の1/1000単位で保持する。 */
export function standardRadius(panels: readonly Panel[]) {
  const span = Math.round(CLOTH_UNITS * Math.max(...panels.map(p => Math.max(p.width, p.height))))
  return Math.min(
    Math.round((span * 110) / 1000),
    Math.max(_standard, Math.round((span * 65) / 1000))
  )
}

export function makePart(
  panel: Panel,
  soil: Soil,
  dirt: Dirt,
  index: number,
  seed: number,
  hunt: boolean,
  baseRadius: number
) {
  const { width, height, cells, layers, detail, fine } = _mask(panel, soil, seed, hunt)
  const paint = () => dirt.setPanel(index, panel, width, height, seed, soil.stain, layers, detail)
  paint()
  const surface = new Surface(width, height, cells, layers)
  const choices = Array.from({ length: AGENTS.length + 1 }, (_, i) => treatment(soil, i - 1))
  return {
    paint,
    panel,
    baseRadius,
    // 短辺は格子数の丸め誤差が大きいため、変換には長辺を使う。
    span: Math.round(CLOTH_UNITS * Math.max(panel.width, panel.height)),
    soil,
    choices,
    fine,
    first: -1,
    used: 0,
    width,
    height,
    surface,
    total: surface.remaining(),
    dirty: true
  }
}

export function treatmentsOf({ soil, used, panel }: ReturnType<typeof makePart>) {
  return AGENTS.flatMap((_, i) =>
    used & (1 << i) ? [{ panel: panel.label, stain: soil.stain, agent: i }] : []
  )
}

export function cellRadius(size: number, width: number, height: number, span: number) {
  return Math.max(1, Math.round((size * Math.max(width, height)) / (10 * span)))
}

export function wipePart(
  part: ReturnType<typeof makePart>,
  px: number,
  py: number,
  finished: number,
  manual: number,
  trial: boolean,
  manualAgent: number,
  boosted: boolean,
  assist: number,
  trace?: (index: number, worked: boolean) => void
) {
  const { panel, surface, width, height } = part
  const x = Math.floor(((px - panel.x) / panel.width + 0.5) * width)
  const y = Math.floor(((py - panel.y) / panel.height + 0.5) * height)
  const edge = Math.min(x, y, width - 1 - x, height - 1 - y)
  const curved = !!panel.radius || panel.material === 'grip'
  const u = Math.min(width - 1, Math.max(0, x))
  const v = Math.min(height - 1, Math.max(0, y))
  const fine = !!part.fine[v * width + u] && edge >= 0
  const normal = toolFor(finished, manual, edge < 8 || (curved && finished >= 6), trial)
  // 自動で畳むときも直前の布幅を保ち、高速なひと拭きの途中に隙間を作らない。
  const tool = fine && manual < 0 ? (finished >= 5 ? 2 : FOLDED) : normal
  const size = part.baseRadius * wipeRadius(finished, manual, trial, boosted)
  const radius = cellRadius(size, width, height, part.span)
  if (edge < -radius) {
    surface.lift()
    trace?.(-1, false)
    return null
  }
  const index =
    assist >= 2 && edge >= 0 ? surface.aim(u, v, radius, assist === 3 ? 8 : 6) : v * width + u
  const a = index % width,
    b = Math.floor(index / width)
  const choice = part.choices[manualAgent + 1] ?? part.choices[0]!
  const before = surface.remaining()
  const worked = surface.wipe(a, b, radius, choice.power)
  trace?.(index, worked > 0)
  if (worked) {
    part.used |= 1 << choice.agent
    part.dirty = true
  }
  return {
    tool,
    agent: choice.agent,
    worked,
    removed: before - surface.remaining(),
    radius: size / (10 * CLOTH_UNITS),
    x: px + ((a - u) * panel.width) / width,
    y: py + ((b - v) * panel.height) / height
  }
}
