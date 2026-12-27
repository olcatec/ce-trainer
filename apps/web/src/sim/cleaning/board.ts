import { rushSize } from '@/sim/cleaning/rushBalance'
import { makePart, wipePart, treatmentsOf, standardRadius } from '@/sim/cleaning/part'
import { targetPanels, faceProgress, faceMask, type Scope } from '@/sim/cleaning/scope'
import { viewFor } from '@/sim/cleaning/exterior'
import { type Device } from '@/sim/cleaning/devices'
import type { Face, Panel } from '@/sim/cleaning/faces'
import type { Dirt } from '@/sim/cleaning/dirt'
import type { Metrics } from '@/sim/cleaning/gamification'
import { soilFor, type Rules } from '@/sim/cleaning/soil'
import { assistLevel, markAt, type Mark } from '@/sim/cleaning/assist'

export class Board {
  trace?: (index: number, worked: boolean) => void
  readonly panels: Panel[]
  readonly baseRadius: number
  readonly total: number
  readonly marks: Mark[] = []
  readonly boosted: boolean
  private readonly _dirt: Dirt
  private readonly _parts: ReturnType<typeof makePart>[]
  private _part = 0
  private _remaining: number
  private readonly _hunt: boolean
  private _started = false
  private readonly _light: boolean
  constructor(
    readonly device: Device,
    dirt: Dirt,
    readonly seed: number,
    light: boolean,
    rules: Rules,
    boosted = false,
    hunt = false,
    readonly rush = false,
    scope: Scope = 'full',
    readonly unit = 0
  ) {
    this._hunt = hunt
    this.boosted = boosted
    this._light = light
    this._dirt = dirt
    dirt.reset()
    const all = viewFor(device, unit).panels
    this.panels = targetPanels(all, scope, seed, hunt, rush)
    this.baseRadius = rush ? rushSize(this).radius : standardRadius(all)
    this._parts = this.panels.map((panel, i) => {
      const soil = soilFor(rules, device, panel, seed, i)
      if (hunt || rush) soil.layers = 1
      return makePart(panel, soil, dirt, i, seed + i, hunt, this.baseRadius)
    })
    this.total = this._parts.reduce((sum, part) => sum + part.total, 0)
    this._remaining = this.total
    this.flush()
  }
  get panel() {
    return this._parts[this._part]!.panel
  }
  get soil() {
    return this._parts[this._part]!.soil
  }
  get challenge() {
    return this._parts.find(p => p.soil.layers > 2)?.soil.stain
  }
  get treatments() {
    return this._parts.flatMap(treatmentsOf)
  }
  get index() {
    return this._part
  }
  get metrics(): Metrics {
    let priority = 0,
      elapsedMs = 0
    for (const { surface } of this._parts) {
      priority += surface.priority()
      elapsedMs += surface.elapsed_ms()
    }
    return {
      device: this.device,
      unit: this.unit,
      faceMask: faceMask(this.panels),
      total: this.total,
      remaining: this._remaining,
      priority,
      elapsedMs
    }
  }
  get assist() {
    return this._hunt ? 0 : assistLevel(this._remaining, this.total)
  }
  get started() {
    return this._started
  }
  get elapsedMs() {
    return this._parts.reduce((sum, part) => sum + part.surface.elapsed_ms(), 0)
  }
  get cleared() {
    return this._parts[this._part]!.surface.remaining() === 0
  }

  /** 取っ手下部だけを残したときは、真上に回す案内を切り替える。 */
  get gripLeft() {
    let side: Panel['underside']
    for (const { surface, panel } of this._parts) {
      if (!surface.remaining()) continue
      if (!panel.underside) return
      side ??= panel.underside
    }
    return this.cleared ? side : this.panel.underside
  }

  get faces() {
    return faceProgress(this._parts, this.panel.face)
  }
  private _first(face: Face) {
    const pending = this._parts.findIndex(p => p.panel.face === face && p.surface.remaining() > 0)
    return pending >= 0 ? pending : this._parts.findIndex(p => p.panel.face === face)
  }
  // 高速なストロークでもWasmからの転送は1区画1フレームにつき1回にまとめる。
  flush(restore = false) {
    if (restore) this._dirt.reset()
    else if (!this._parts.some(part => part.dirty)) return
    this.marks.length = 0
    this._parts.forEach((part, index) => {
      if (restore) part.paint()
      else if (!part.dirty) return
      const { surface, total } = part
      const mask = surface.mask()
      part.first = mask.findIndex(value => value !== 0)
      this._dirt.update(index, mask, this._light || surface.remaining() * 5 <= total)
      part.dirty = false
    })
    this._dirt.guide(this.assist > 0)
    if (this.gripLeft || this.assist) {
      for (const { first: n, width, height, panel } of this._parts) {
        if (n >= 0) this.marks.push(markAt(panel, width, height, n))
      }
    }
  }
  focus(index: number) {
    if (index < 0 || index === this._part) return
    this.lift()
    this._part = index
  }
  select(face: Face) {
    this.focus(this._first(face))
  }
  advance(ms: number) {
    if (this._started) this._parts.find(p => p.surface.remaining() > 0)?.surface.advance(ms)
  }
  lift() {
    this._parts[this._part]!.surface.lift()
    this.trace?.(-1, false)
  }
  private _nextIndex() {
    for (let i = 0; i < this._parts.length; i++) {
      const index = (this._part + i) % this._parts.length
      if (this._parts[index]!.surface.remaining()) return index
    }
    return this._part
  }
  next() {
    const target = this._nextIndex()
    if (this._part === target) return false
    this.focus(target)
    return true
  }
  wipe(px: number, py: number, finished: number, manual: number, trial: boolean, manualAgent = -1) {
    const change = wipePart(
      this._parts[this._part]!,
      px,
      py,
      finished,
      manual,
      trial,
      manualAgent,
      this.boosted,
      this.assist,
      this.trace
    )
    if (change?.worked) {
      this._started = true
      this._remaining -= change.removed
    }
    return change
  }
  get guide() {
    if (!this.marks.length && !(this._started && this.cleared)) return
    const { panel, width, height, first } = this._parts[this._nextIndex()]!
    if (first >= 0) return markAt(panel, width, height, first)
  }
  target() {
    const { surface, width, height } = this._parts[this._part]!
    const n = surface.mask().findIndex(value => value !== 0)
    const { x, y } = markAt(this.panel, width, height, n)
    return [x, y, this.panel.z] as const
  }
  dispose() {
    for (const item of this._parts) item.surface.free()
  }
}
