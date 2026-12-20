/**
 * フリーズした波形の上の 2 本のキャリパー。ドラッグで動かし、間の時間(ms)とレートを出す。
 * 右上に「フリーズ中」の印も出す(フリーズの間だけ見える)
 */
import { Container, Graphics, Rectangle, type FederatedPointerEvent, type Text } from 'pixi.js'
import { THEME } from './theme'
import { makeLabel } from './widgets'

/** 線をつかめる距離(px) */
const _GRAB = 40

export class Calipers extends Container {
  private readonly _lines = new Graphics()
  private readonly _plate = new Graphics()
  private readonly _label: Text
  private readonly _width: number
  private _height: number
  private _msPerPx: number
  private readonly _perMinute: (bpm: number) => string
  /** 2 本の線の横の位置(px) */
  private readonly _x: [number, number]
  private _dragging: 0 | 1 | null = null

  constructor(
    width: number,
    height: number,
    windowMs: number,
    perMinute: (bpm: number) => string,
    frozenLabel: string
  ) {
    super()
    this._width = width
    this._height = height
    this._msPerPx = windowMs / width
    this._perMinute = perMinute
    this._x = [width * 0.3, width * 0.3 + 1000 / this._msPerPx]
    this._label = makeLabel('', 14, THEME.text, true)
    this._label.anchor.set(0.5, 0)
    const badgeText = makeLabel(frozenLabel, 13, THEME.stripBg, true)
    badgeText.anchor.set(1, 0)
    badgeText.position.set(width - 20, 12)
    const badge = new Graphics()
      .roundRect(width - 32 - badgeText.width, 6, badgeText.width + 24, 28, 14)
      .fill(THEME.accentText)
    this.addChild(this._lines, this._plate, this._label, badge, badgeText)
    this.eventMode = 'static'
    this.cursor = 'ew-resize'
    this.hitArea = new Rectangle(0, 0, width, height)
    this.on('pointerdown', event => this._grab(event))
    this.on('globalpointermove', event => this._drag(event))
    this.on('pointerup', () => (this._dragging = null))
    this.on('pointerupoutside', () => (this._dragging = null))
    this._draw()
  }
  /** 画面の幅に当たる時間が変わったとき(ペーパースピード) */
  setWindow(windowMs: number): void {
    this._msPerPx = windowMs / this._width
    this._draw()
  }

  /** 波形の高さが変わったとき(ホーム・設定の画面)に合わせる */
  setHeight(height: number): void {
    this._height = height
    this.hitArea = new Rectangle(0, 0, this._width, height)
    this._draw()
  }

  /** 2 本の線の間の時間(ms) */
  get intervalMs(): number {
    return Math.round(Math.abs(this._x[1] - this._x[0]) * this._msPerPx)
  }

  private _grab(event: FederatedPointerEvent): void {
    const x = this.toLocal(event.global).x
    const distances = this._x.map(at => Math.abs(at - x))
    const nearest: 0 | 1 = (distances[0] ?? 0) <= (distances[1] ?? 0) ? 0 : 1
    // 線の近くを押したらその線を、離れた所を押したら近い方の線をそこへ動かす
    this._dragging = nearest
    if ((distances[nearest] ?? 0) > _GRAB) this._move(x)
  }

  private _drag(event: FederatedPointerEvent): void {
    if (this._dragging === null) return
    this._move(this.toLocal(event.global).x)
  }

  private _move(x: number): void {
    if (this._dragging === null) return
    this._x[this._dragging] = Math.max(2, Math.min(this._width - 2, x))
    this._draw()
  }

  private _draw(): void {
    const g = this._lines.clear()
    for (const x of this._x) {
      g.moveTo(x, 0).lineTo(x, this._height).stroke({ width: 2, color: THEME.accentText })
      g.circle(x, this._height - 12, 7).fill(THEME.accentText)
    }
    const [left, right] = [Math.min(...this._x), Math.max(...this._x)]
    g.moveTo(left, 18).lineTo(right, 18).stroke({ width: 1, color: THEME.accentText, alpha: 0.7 })
    const ms = this.intervalMs
    const bpm = ms > 0 ? Math.round(60_000 / ms) : 0
    this._label.text = `${ms} ms  ·  ${this._perMinute(bpm)}`
    const middle = Math.max(
      this._label.width / 2 + 12,
      Math.min(this._width - this._label.width / 2 - 12, (left + right) / 2)
    )
    this._label.position.set(middle, 26)
    this._plate
      .clear()
      .roundRect(middle - this._label.width / 2 - 10, 22, this._label.width + 20, 26, 13)
      .fill({ color: THEME.stripBg, alpha: 0.9 })
      .stroke({ width: 1, color: THEME.accentText })
  }
}
