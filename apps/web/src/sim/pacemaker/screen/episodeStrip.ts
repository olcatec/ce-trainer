/**
 * エピソードの保存波形を描く(流れない。見る範囲を左右に動かす)。心房・心室の心内心電図とマーカー、検出の線。
 * 実機の保存波形にならい、体表心電図は出さない(機器は残さないため)
 */
import { Container, Graphics, type Text } from 'pixi.js'
import type { EpisodeTrace } from '../episodes'
import { makeStripGrid, StripMarks } from './stripMarks'
import { LAYOUT, THEME } from './theme'
import { makeLabel } from './widgets'

const _MARKER_LANE = 60

interface Lane {
  /** コアの波形の中の位置(1: 心房・2: 心室) */
  index: number
  label: string
  scaleMv: number
}

export class EpisodeStrip extends Container {
  private readonly _width: number
  private readonly _height: number
  private readonly _lanes: Lane[]
  private readonly _laneHeight: number
  private readonly _grid = new Container()
  private readonly _traces = new Graphics()
  private readonly _onset = new Graphics()
  private readonly _onsetLabel: Text
  private _marks: StripMarks | null = null
  private _trace: EpisodeTrace | null = null
  private _start = 0
  private _span = 8000

  constructor(width: number, height: number, lanes: Lane[], onsetText: string) {
    super()
    this._width = width
    this._height = height
    this._lanes = lanes
    this._laneHeight = (height - _MARKER_LANE) / lanes.length
    const bg = new Graphics().roundRect(0, 0, width, height, LAYOUT.radius).fill(THEME.stripBg)
    const frame = new Graphics()
      .roundRect(0, 0, width, height, LAYOUT.radius)
      .stroke({ width: 1, color: THEME.border })
    this._onsetLabel = makeLabel(onsetText, 12, THEME.marker, true)
    this.addChild(bg, this._grid, this._traces, this._onset, this._onsetLabel, frame)
    lanes.forEach((lane, index) => {
      const label = makeLabel(lane.label, 12, THEME.egm, true)
      label.position.set(14, index * this._laneHeight + 8)
      this.addChild(label)
    })
  }

  /** 保存波形を入れる(null で消す)。マーカーは 1 回だけ作り、動かすときは並べ直すだけにする */
  setTrace(trace: EpisodeTrace | null): void {
    this._trace = trace
    this._marks?.destroy({ children: true })
    this._marks = null
    if (trace) {
      this._marks = new StripMarks(this._width, this._lanes.length > 1)
      this._marks.y = this._lanes.length * this._laneHeight
      for (const event of trace.events) this._marks.add(event)
      this.addChildAt(this._marks, this.getChildIndex(this._onset))
    }
    this._draw()
  }

  /** 見る範囲(ms)。記録の長さを超えないように詰める */
  setWindow(start: number, span: number): void {
    const length = this.lengthMs
    this._span = span
    // 波形の配列を刻みで引くので、整数に丸める(引いた幅は小数になる)
    this._start = Math.round(Math.max(0, Math.min(start, Math.max(0, length - span))))
    this._draw()
  }

  /** 波形を左右に引いて、見る範囲を動かせるようにする */
  enableDrag(): void {
    let from: { x: number; start: number } | null = null
    this.eventMode = 'static'
    this.cursor = 'grab'
    this.on('pointerdown', event => {
      from = { x: this.toLocal(event.global).x, start: this._start }
    })
    this.on('globalpointermove', event => {
      if (!from) return
      const dx = this.toLocal(event.global).x - from.x
      this.setWindow(from.start - (dx * this._span) / this._width, this._span)
    })
    const stop = () => (from = null)
    this.on('pointerup', stop)
    this.on('pointerupoutside', stop)
  }

  get start(): number {
    return this._start
  }

  get lengthMs(): number {
    return this._trace ? this._trace.samples.length / this._trace.channels : 0
  }

  private _x(tick: number): number {
    return ((tick - this._start) * this._width) / this._span
  }

  private _draw(): void {
    for (const child of this._grid.removeChildren()) child.destroy()
    this._grid.addChild(
      makeStripGrid(
        this._width,
        this._lanes.map(() => this._laneHeight),
        this._span
      )
    )
    const g = this._traces.clear()
    const trace = this._trace
    this._onset.clear()
    this._onsetLabel.visible = false
    if (!trace) return
    const end = Math.min(this.lengthMs, this._start + this._span)
    // 1 画素あたりの刻みの中で、いちばん振れの大きい値を使う(細いスパイクを落とさない)
    const bucket = Math.max(1, Math.floor(this._span / this._width))
    this._lanes.forEach((lane, index) => {
      const mid = (index + 0.5) * this._laneHeight
      const gain = (this._laneHeight * 0.42) / lane.scaleMv
      for (let tick = this._start; tick < end; tick += bucket) {
        let peak = 0
        for (let i = tick; i < Math.min(tick + bucket, end); i++) {
          const value = trace.samples[i * trace.channels + lane.index] ?? 0
          if (Math.abs(value) > Math.abs(peak)) peak = value
        }
        const y = mid - Math.max(-lane.scaleMv, Math.min(lane.scaleMv, peak)) * gain
        if (tick === this._start) g.moveTo(this._x(tick), y)
        else g.lineTo(this._x(tick), y)
      }
      g.stroke({ width: 1.6, color: THEME.egm })
    })
    this._marks?.layout(end, this._span, tick => this._x(tick), false)
    // 検出(発作の始まり)の線
    if (trace.onsetTick >= this._start && trace.onsetTick <= end) {
      const x = this._x(trace.onsetTick)
      for (let y = 0; y < this._height; y += 12) this._onset.moveTo(x, y).lineTo(x, y + 6)
      this._onset.stroke({ width: 2, color: THEME.marker })
      this._onsetLabel.visible = true
      this._onsetLabel.position.set(Math.min(x + 6, this._width - 60), 6)
    }
  }
}
