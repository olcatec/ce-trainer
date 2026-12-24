/**
 * 数値の窓。左上にラベルと単位、その下に上下限の小さな表示(上限・下限)、右寄せで大きな値。
 * 知らせるときは反転する(背景を色で塗り、字を黒に)。点滅は `tick` に渡す時計で切り替える
 */
import { Container, Graphics, Text } from 'pixi.js'
import { limitText, tileText } from './format'
import type { TileLayout } from './layout'
import { ALARM_BLINK_MS, MONITOR_FONT, MONITOR_THEME, NUMERIC_COLOR } from './theme'
import type { MonitorFrame, MonitorLimitRange, MonitorNumericKey } from './types'

/** NIBP をこれより前に測った値は薄くする(ms) */
const _NIBP_STALE_MS = 30 * 60 * 1000

function _text(size: number, color: number, bold = false): Text {
  return new Text({
    text: '',
    style: {
      fontFamily: MONITOR_FONT,
      fontSize: size,
      fill: color,
      fontWeight: bold ? '700' : '400'
    }
  })
}

export class NumericTile extends Container {
  private readonly _bg = new Graphics()
  private readonly _label: Text
  private readonly _unit: Text
  private readonly _high: Text
  private readonly _low: Text
  private readonly _main: Text
  private readonly _sub: Text
  private _rect: TileLayout | null = null
  private _alert: { color: number; blinkMs: number } | null = null
  private _inverse = false

  constructor(
    readonly key: MonitorNumericKey,
    label: string,
    unit: string,
    private readonly _color: number
  ) {
    super()
    this._label = _text(14, _color, true)
    this._label.text = label
    this._unit = _text(11, MONITOR_THEME.dim)
    this._unit.text = unit
    this._high = _text(10, MONITOR_THEME.dim)
    this._low = _text(10, MONITOR_THEME.dim)
    this._main = _text(40, _color, true)
    this._main.anchor.set(1, 0.5)
    this._sub = _text(16, _color, true)
    this._sub.anchor.set(1, 0)
    this.addChild(this._bg, this._label, this._unit, this._high, this._low, this._main, this._sub)
  }

  setRect(rect: TileLayout): void {
    this._rect = rect
    this.position.set(rect.x, rect.y)
    const small = Math.max(20, Math.min(26, Math.round(rect.height * 0.26)))
    this._label.style.fontSize = small
    this._label.position.set(8, 4)
    const limit = Math.max(11, small - 5)
    this._unit.style.fontSize = limit
    this._high.style.fontSize = limit
    this._low.style.fontSize = limit
    this._high.position.set(8, small + 6)
    this._low.position.set(8, small + 6 + limit + 1)
    this._main.style.fontSize = rect.valueSize
    this._sub.style.fontSize = Math.max(10, Math.round(rect.valueSize * 0.42))
    this._layoutText()
    this._draw()
  }

  /**
   * 1 回の更新を窓に映す。反転の色はいつも項目の色(2026-12-14 オーナー指示。優先度の色は上の帯だけ)。
   * 関わるアラームがあれば優先度の周期で点滅(注意は点灯)、上下限を外れただけなら点灯
   */
  applyFrame(
    frame: MonitorFrame,
    range: MonitorLimitRange | undefined,
    outside: boolean,
    clockMs: number
  ): void {
    const key = this.key
    const text = tileText(frame, key)
    const stale =
      key === 'nibp' && !!frame.nibp && clockMs - frame.nibp.measuredAtMs > _NIBP_STALE_MS
    this.setValue(text.main, text.sub, stale ? 0.5 : 1)
    const [high, low] = limitText(range, key)
    this.setLimits(high, low)
    const alarm = frame.alarms.find(a => a.key === key)
    if (alarm) {
      this.setAlert({ color: NUMERIC_COLOR[key], blinkMs: ALARM_BLINK_MS[alarm.priority] })
    } else if (outside) this.setAlert({ color: NUMERIC_COLOR[key], blinkMs: 0 })
    else this.setAlert(null)
  }

  /** 値の文。`sub` は値の下の小さな文(動脈圧の平均など) */
  setValue(main: string, sub: string, alpha = 1): void {
    if (this._main.text !== main) this._main.text = main
    if (this._sub.text !== sub) this._sub.text = sub
    this._main.alpha = alpha
    this._sub.alpha = alpha
    this._layoutText()
  }

  setLimits(high: string, low: string): void {
    this._high.text = high
    this._low.text = low
  }

  /** 知らせる色と点滅の周期(0 は点灯)。null で戻す */
  setAlert(alert: { color: number; blinkMs: number } | null): void {
    const same = alert?.color === this._alert?.color && alert?.blinkMs === this._alert?.blinkMs
    if (same) return
    this._alert = alert
    this._inverse = alert !== null
    this._draw()
  }

  /** 点滅の切り替え(シミュレーションの時計の ms) */
  tick(clockMs: number): void {
    const a = this._alert
    const on = a !== null && (a.blinkMs === 0 || Math.floor(clockMs / a.blinkMs) % 2 === 0)
    if (on === this._inverse) return
    this._inverse = on
    this._draw()
  }

  /** いま反転しているか */
  get inverse(): boolean {
    return this._inverse
  }

  private _layoutText(): void {
    const r = this._rect
    if (!r) return
    this._unit.position.set(this._label.x + this._label.width + 6, this._label.y + 3)
    // 狭い窓では単位を省く(隣の窓にはみ出さないように)
    this._unit.visible = this._unit.x + this._unit.width <= r.width - 4
    // 数字は窓の幅(上下限の文字の右)に収まらないときだけ縮める
    this._main.scale.set(1)
    const room = r.width - 16 - Math.max(this._high.width, this._low.width)
    if (this._main.width > room && room > 0) this._main.scale.set(room / this._main.width)
    const hasSub = this._sub.text !== ''
    this._main.position.set(r.width - 8, r.height * (hasSub ? 0.46 : 0.58))
    // かっこの平均は窓の下にはみ出さない所まで上げる
    const subY = Math.min(this._main.y + this._main.height * 0.42, r.height - this._sub.height - 2)
    this._sub.position.set(r.width - 8, subY)
    // 単位が数字と重なるときも省く(スマホの ART など、数字が窓の上の方まで大きい窓)
    const mainLeft = this._main.x - this._main.width
    const mainTop = this._main.y - this._main.height / 2
    const unitBottom = this._unit.y + this._unit.height
    if (this._unit.x + this._unit.width > mainLeft - 4 && unitBottom > mainTop + 4)
      this._unit.visible = false
  }

  private _draw(): void {
    const r = this._rect
    if (!r) return
    const g = this._bg.clear().rect(0, 0, r.width, r.height)
    if (this._inverse && this._alert) g.fill(this._alert.color)
    else g.fill(MONITOR_THEME.bg)
    g.rect(0.5, 0.5, r.width - 1, r.height - 1).stroke({ width: 1, color: MONITOR_THEME.divider })
    const fg = this._inverse ? MONITOR_THEME.inverseText : this._color
    const dim = this._inverse ? MONITOR_THEME.inverseText : MONITOR_THEME.dim
    this._label.style.fill = fg
    this._main.style.fill = fg
    this._sub.style.fill = fg
    this._unit.style.fill = dim
    this._high.style.fill = dim
    this._low.style.fill = dim
  }
}
