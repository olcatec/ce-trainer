/**
 * 上の帯。左に時刻(シミュレーションの時計)、中央寄りにアラームの文(優先度の色の地に黒の字)、右に消音の印。
 * 鳴っているアラームが複数なら、いちばん高い優先度の文を出し、ほかの数を「+N」で添える
 */
import { Container, Graphics, Text } from 'pixi.js'
import type { Rect } from './layout'
import { topAlarmOf } from './alarmOrder'
import { ALARM_BLINK_MS, ALARM_COLOR, MONITOR_FONT, MONITOR_THEME } from './theme'
import type { MonitorAlarm } from './types'

export class MonitorBand extends Container {
  private readonly _bg = new Graphics()
  private readonly _alarmBg = new Graphics()
  private readonly _clock: Text
  private readonly _alarm: Text
  private readonly _silenced: Text
  private _rect: Rect = { x: 0, y: 0, width: 100, height: 20 }
  private _top: MonitorAlarm | null = null
  private _lit = false

  constructor(silencedLabel: string) {
    super()
    const style = (fill: number, bold = false) => ({
      fontFamily: MONITOR_FONT,
      fontSize: 14,
      fill,
      fontWeight: bold ? ('700' as const) : ('400' as const)
    })
    this._clock = new Text({ text: '00:00:00', style: style(MONITOR_THEME.text) })
    this._alarm = new Text({ text: '', style: style(MONITOR_THEME.inverseText, true) })
    this._alarm.anchor.set(0.5)
    this._silenced = new Text({ text: silencedLabel, style: style(MONITOR_THEME.dim, true) })
    this._silenced.anchor.set(1, 0.5)
    this._silenced.visible = false
    this.addChild(this._bg, this._alarmBg, this._clock, this._alarm, this._silenced)
  }

  setRect(rect: Rect): void {
    this._rect = rect
    const size = Math.max(10, Math.round(rect.height * 0.5))
    for (const text of [this._clock, this._alarm, this._silenced]) text.style.fontSize = size
    this._clock.position.set(8, (rect.height - this._clock.height) / 2)
    this._alarm.position.set(rect.width * 0.45, rect.height / 2)
    this._silenced.position.set(rect.width - 8, rect.height / 2)
    this._bg.clear().rect(0, 0, rect.width, rect.height).fill(MONITOR_THEME.band)
    this._drawAlarm()
  }

  setClock(text: string): void {
    if (this._clock.text !== text) this._clock.text = text
  }

  setSilenced(silenced: boolean): void {
    this._silenced.visible = silenced
  }

  setAlarms(alarms: readonly MonitorAlarm[]): void {
    const top = topAlarmOf(alarms)
    const extra = alarms.length > 1 ? `  +${alarms.length - 1}` : ''
    const text = top ? `${top.message}${extra}` : ''
    const changed = top?.priority !== this._top?.priority || this._alarm.text !== text
    this._top = top
    if (!changed) return
    this._alarm.text = text
    this._lit = top !== null
    this._drawAlarm()
  }

  /** 点滅の切り替え(シミュレーションの時計の ms) */
  tick(clockMs: number): void {
    const top = this._top
    if (!top) return
    const period = ALARM_BLINK_MS[top.priority]
    const lit = period === 0 || Math.floor(clockMs / period) % 2 === 0
    if (lit === this._lit) return
    this._lit = lit
    this._drawAlarm()
  }

  private _drawAlarm(): void {
    const g = this._alarmBg.clear()
    const top = this._top
    this._alarm.visible = top !== null
    if (!top) return
    const color = ALARM_COLOR[top.priority]
    const width = Math.min(this._rect.width * 0.62, this._alarm.width + this._rect.height * 1.2)
    const height = this._rect.height * 0.8
    g.roundRect(this._alarm.x - width / 2, (this._rect.height - height) / 2, width, height, 3)
    if (this._lit) g.fill(color)
    else g.stroke({ width: 1.5, color })
    this._alarm.style.fill = this._lit ? MONITOR_THEME.inverseText : color
  }
}
