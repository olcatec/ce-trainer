/**
 * 呼吸器の波形(気道内圧・流量・換気量を時間の軸で縦に積む。複数社に共通の作法)。
 * 目盛りの値は左の余白に、0 の線は濃く、ほかの目盛りは薄く引く。範囲は 1 周の値から自動で選ぶ(waveScale.ts)。
 * 患者がトリガーした呼吸の始まりに、気道内圧の段の上端の ▼ と、段を通る細い縦線を出す(2026-12-15 オーナー指示)。
 * 右上に「▼ 患者のトリガー」
 */
import { Container, Graphics, type Text } from 'pixi.js'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { LaneSpec } from './layout'
import type { SweepTrace } from './sweep'
import { valueToY } from './sweep'
import { VENT_THEME } from './ventTheme'
import { extentOf, waveScale, zeroY, type WaveScale } from './waveScale'

/** 目盛りを選び直す間隔(フレーム) */
const _RESCALE_FRAMES = 15

interface _Lane {
  spec: LaneSpec
  scale: WaveScale | null
  grid: Graphics
  numbers: Container
}

function _fmt(value: number): string {
  return String(Math.round(value))
}

export class WaveLanes extends Container {
  private readonly _lanes: _Lane[]
  private readonly _lines = new Graphics()
  private readonly _marks = new Graphics()
  private _frame = 0

  constructor(
    lanes: LaneSpec[],
    private readonly _font: number,
    triggerLabel = ''
  ) {
    super()
    this._lanes = lanes.map(spec => {
      const grid = new Graphics()
      const numbers = new Container()
      this.addChild(grid, numbers)
      const name = makeLabel(`${spec.label}  ${spec.unit}`, this._font, spec.color, true)
      name.position.set(spec.box.x + 6, spec.box.y + 2)
      this.addChild(name)
      return { spec, scale: null, grid, numbers }
    })
    const first = lanes[0]
    if (first && triggerLabel) {
      const legend = makeLabel(`▼ ${triggerLabel}`, this._font - 4, VENT_THEME.trigger, true)
      legend.anchor.set(1, 0)
      legend.position.set(first.box.x + first.box.width - 6, first.box.y + 3)
      this.addChild(legend)
    }
    this.addChild(this._marks, this._lines)
  }

  /** 患者がトリガーした呼吸の始まりの印(掃引の点の位置) */
  private _drawTriggers(trace: SweepTrace, triggers: Uint8Array): void {
    const g = this._marks.clear()
    const first = this._lanes[0]
    const last = this._lanes[this._lanes.length - 1]
    if (!first || !last) return
    const top = first.spec.box.y
    const bottom = last.spec.box.y + last.spec.box.height
    const { x, width } = first.spec.box
    let any = false
    for (let i = 0; i < trace.points; i++) {
      if (triggers[i] !== 1 || !trace.visible(i)) continue
      const px = x + (i / (trace.points - 1)) * width
      g.moveTo(px, top).lineTo(px, bottom)
      any = true
    }
    if (!any) return
    g.stroke({ width: 1, color: VENT_THEME.trigger, alpha: 0.35 })
    for (let i = 0; i < trace.points; i++) {
      if (triggers[i] !== 1 || !trace.visible(i)) continue
      const px = x + (i / (trace.points - 1)) * width
      g.poly([px - 7, top + 1, px + 7, top + 1, px, top + 13]).fill(VENT_THEME.trigger)
    }
  }

  /** 波形を描く(毎フレーム)。目盛りはときどき選び直す */
  draw(traces: SweepTrace[], triggers?: Uint8Array): void {
    const rescale = this._frame++ % _RESCALE_FRAMES === 0
    if (triggers && traces[0]) this._drawTriggers(traces[0], triggers)
    const g = this._lines.clear()
    for (const lane of this._lanes) {
      const trace = traces[lane.spec.channel]!
      if (rescale || !lane.scale) this._rescale(lane, trace)
      const scale = lane.scale!
      const { x, y, width, height } = lane.spec.box
      let drawing = false
      for (let i = 0; i < trace.points; i++) {
        if (!trace.visible(i)) {
          drawing = false
          continue
        }
        const px = x + (i / (trace.points - 1)) * width
        const py = y + valueToY(trace.values[i]!, scale.low, scale.high, height)
        if (drawing) g.lineTo(px, py)
        else g.moveTo(px, py)
        drawing = true
      }
      g.stroke({ width: 2, color: lane.spec.color })
      const cursor = x + (trace.head / (trace.points - 1)) * width
      g.moveTo(cursor, y)
        .lineTo(cursor, y + height)
        .stroke({ width: 1, color: VENT_THEME.sweepCursor })
    }
  }

  private _rescale(lane: _Lane, trace: SweepTrace): void {
    const { min, max } = extentOf(trace.values)
    const next = waveScale(lane.spec.channel, min, max)
    const prev = lane.scale
    if (prev && prev.low === next.low && prev.high === next.high) return
    lane.scale = next
    this._drawGrid(lane, next)
  }

  private _drawGrid(lane: _Lane, scale: WaveScale): void {
    const { x, y, width, height } = lane.spec.box
    const g = lane.grid.clear()
    g.rect(x, y, width, height).stroke({ width: 1, color: VENT_THEME.grid })
    for (const tick of scale.ticks) {
      const ty = y + valueToY(tick, scale.low, scale.high, height)
      g.moveTo(x, ty)
        .lineTo(x + width, ty)
        .stroke({ width: 1, color: VENT_THEME.grid })
    }
    const zy = y + zeroY(scale, height)
    g.moveTo(x, zy)
      .lineTo(x + width, zy)
      .stroke({ width: 1, color: VENT_THEME.zero })
    lane.numbers.removeChildren().forEach(child => child.destroy())
    const marks: Array<[number, number]> = [
      [scale.high, y],
      [0, zy],
      ...scale.ticks.map((tick): [number, number] => [
        tick,
        y + valueToY(tick, scale.low, scale.high, height)
      ])
    ]
    for (const [value, at] of marks) {
      const text: Text = makeLabel(_fmt(value), this._font - 2, VENT_THEME.dim)
      text.anchor.set(1, 0.5)
      text.position.set(x - 6, Math.min(y + height - 6, Math.max(y + 6, at)))
      lane.numbers.addChild(text)
    }
  }
}
