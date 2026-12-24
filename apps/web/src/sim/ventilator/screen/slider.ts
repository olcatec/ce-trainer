/**
 * 横のスライダー(つまみを前提にしない操作。docs/research/ventilator-ui.md の「スライダーと増減のボタン」)。
 * 押した位置・引いた位置の割合(0〜1)を知らせるだけで、刻みと範囲は呼ぶ側(操作パネルの状態)が決める
 */
import { Container, Graphics, Rectangle, type FederatedPointerEvent } from 'pixi.js'
import { VENT_THEME } from './ventTheme'

export class Slider extends Container {
  private readonly _track = new Graphics()
  private _ratio = 0
  private _dragging = false
  private _enabled = true

  constructor(
    private readonly _width: number,
    private readonly _height: number,
    private readonly _onChange: (ratio: number) => void
  ) {
    super()
    this.addChild(this._track)
    this.eventMode = 'static'
    this.cursor = 'pointer'
    this.hitArea = new Rectangle(0, 0, _width, _height)
    this.on('pointerdown', event => {
      if (!this._enabled) return
      this._dragging = true
      this._emit(event)
    })
    this.on('globalpointermove', event => {
      if (this._dragging) this._emit(event)
    })
    this.on('pointerup', () => (this._dragging = false))
    this.on('pointerupoutside', () => (this._dragging = false))
    this._draw()
  }

  private _emit(event: FederatedPointerEvent): void {
    const x = event.getLocalPosition(this).x
    const pad = this._height / 2
    const ratio = Math.min(1, Math.max(0, (x - pad) / (this._width - pad * 2)))
    this._onChange(ratio)
  }

  /** つまみの位置(0〜1。知らせはしない) */
  setRatio(ratio: number): void {
    const next = Math.min(1, Math.max(0, ratio))
    if (next === this._ratio) return
    this._ratio = next
    this._draw()
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this._enabled) return
    this._enabled = enabled
    if (!enabled) this._dragging = false
    this.cursor = enabled ? 'pointer' : 'default'
    this._draw()
  }

  private _draw(): void {
    const h = this._height
    const pad = h / 2
    const trackY = h / 2 - 4
    const knobX = pad + this._ratio * (this._width - pad * 2)
    const color = this._enabled ? VENT_THEME.selected : VENT_THEME.faint
    this._track
      .clear()
      .roundRect(pad, trackY, this._width - pad * 2, 8, 4)
      .fill(VENT_THEME.cardRaised)
      .roundRect(pad, trackY, knobX - pad, 8, 4)
      .fill(color)
      .circle(knobX, h / 2, h * 0.36)
      .fill(this._enabled ? VENT_THEME.text : VENT_THEME.faint)
      .stroke({ width: 3, color })
  }
}
