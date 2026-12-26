import { arcAngle, type Panel } from '@/sim/cleaning/faces'

export interface Bead {
  panel: Panel
  x: number
  y: number
  radius: number
  dx: number
  dy: number
  born: number
  life: number
  foam: boolean
}

function _limit(value: number, base: number, length: number) {
  return Math.max(base - length * 0.49, Math.min(base + length * 0.49, value))
}

/** 液滴の移動は外装の接平面上で計算し、グリップでは弧長に沿って転がす。描画専用。 */
export function beadAt(b: Bead, now: number) {
  const t = Math.max(0, (now - b.born) / b.life)
  if (t >= 1) return
  const travel = 1 - Math.exp(-4 * t)
  const gravity = b.panel.face === 'top' ? Math.sin(arcAngle(b.panel, b.y)) : 1
  const slide = gravity * b.radius * (b.foam ? 0.2 : 1.45) * t * t
  const x = _limit(b.x + b.dx * travel, b.panel.x, b.panel.width)
  const y = _limit(b.y + b.dy * travel - slide, b.panel.y, b.panel.height)
  const radius = b.radius * (1 - (1 - t) ** 10) * (b.foam ? 1 + t * 0.22 : 1 - 0.32 * t)
  return { x, y, radius, alpha: Math.min(1, (1 - t) * (b.foam ? 4 : 2)) }
}

export const BEAD_LIMIT = 64
/** 描画頻度に関係なく、布が一定距離を進むごとに少数だけ生成する。 */
export class Droplets {
  readonly beads: Bead[] = []
  private _index = 0
  private _last?: { panel: Panel; x: number; y: number }
  add(panel: Panel, x: number, y: number, radius: number, now: number, foam: boolean) {
    const last = this._last
    const dx = last?.panel === panel ? x - last.x : 0
    const dy = last?.panel === panel ? y - last.y : 0
    const length = Math.hypot(dx, dy)
    if (last?.panel === panel && length < radius * 0.48) return
    this._last = { panel, x, y }
    const step = length > 0 ? 1 / length : 0
    for (let i = 0; i < (foam ? 4 : 3); i++) {
      const n = this._index++
      const a = n * 2.4
      const side = (n % 2 ? 1 : -1) * (0.54 + 0.34 * Math.cos(n * 1.3))
      const ux = step ? dx * step : Math.cos(a)
      const uy = step ? dy * step : Math.sin(a)
      const ox = -uy * side
      const oy = ux * side
      const bubble = foam ? i !== 1 : i === 2
      this.beads[n % BEAD_LIMIT] = {
        panel,
        x: x + ox * radius,
        y: y + oy * radius,
        radius: radius * (bubble ? 0.14 + 0.07 * Math.cos(a) : 0.09 + 0.045 * Math.sin(a)),
        dx: (ox * 0.42 + ux * 0.31) * radius,
        dy: (oy * 0.42 + uy * 0.31) * radius,
        born: now,
        life: 330 + ((n * 59) % 230),
        foam: bubble
      }
    }
  }
  lift() {
    this._last = undefined
  }
  reset() {
    this.beads.length = 0
    this._index = 0
    this.lift()
  }
}
