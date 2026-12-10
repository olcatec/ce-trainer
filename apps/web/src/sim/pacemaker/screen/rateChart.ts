/** レート応答の図。患者の活動(安静・歩行・速歩)ごとに、目標のレートを棒で示す(コアの adaptive.rs と同じ式) */
import { Container, Graphics } from 'pixi.js'
import type { Translate } from './actions'
import { THEME } from './theme'
import { makeLabel } from './widgets'

export interface RateValues {
  rate_response: boolean
  lower_rate_bpm: number
  max_sensor_rate_bpm: number
  activity_threshold: number
  response_factor: number
}

/** 活動(0: 安静・1: 歩行・2: 速歩)の目標のレート */
export function targetRate(values: RateValues, activity: number): number {
  const { lower_rate_bpm: lower } = values
  const max = Math.max(values.max_sensor_rate_bpm, lower)
  if (!values.rate_response) return lower
  const net = Math.max(0, activity * 4 - values.activity_threshold)
  const share = Math.min(32, net * values.response_factor)
  return Math.floor((lower * 100 + ((max - lower) * 100 * share) / 32) / 100)
}

export class RateChart extends Container {
  private readonly _g = new Graphics()
  private readonly _labels = new Container()
  private readonly _width: number
  private readonly _height: number
  private readonly _t: Translate

  constructor(width: number, height: number, t: Translate) {
    super()
    this._width = width
    this._height = height
    this._t = t
    this.addChild(this._g, this._labels)
  }

  draw(values: RateValues): void {
    const t = this._t
    const g = this._g.clear()
    for (const child of this._labels.removeChildren()) child.destroy()
    const top = 180
    const bottom = this._height - 24
    const y = (bpm: number) => bottom - ((bpm - 30) * (bottom - 10)) / (top - 30)
    const line = (bpm: number, color: number, label: string) => {
      g.moveTo(0, y(bpm)).lineTo(this._width, y(bpm)).stroke({ width: 1, color, alpha: 0.8 })
      const text = makeLabel(label, 11, color, true)
      text.anchor.set(1, 1)
      text.position.set(this._width, y(bpm) - 2)
      this._labels.addChild(text)
    }
    line(values.lower_rate_bpm, THEME.dim, t('下限 {value}', { value: values.lower_rate_bpm }))
    if (values.rate_response) {
      line(
        values.max_sensor_rate_bpm,
        THEME.warn,
        t('最大 {value}', { value: values.max_sensor_rate_bpm })
      )
    }
    const names = [t('安静'), t('歩行'), t('速歩')]
    const slot = (this._width - 60) / names.length
    names.forEach((name, activity) => {
      const rate = targetRate(values, activity)
      const x = 10 + activity * slot + slot * 0.2
      const width = slot * 0.5
      g.roundRect(x, y(rate), width, bottom - y(rate), 6).fill({ color: THEME.accent, alpha: 0.85 })
      const value = makeLabel(t('{value} /分', { value: rate }), 13, THEME.text, true)
      value.anchor.set(0.5, 1)
      value.position.set(x + width / 2, y(rate) - 4)
      const label = makeLabel(name, 12, THEME.dim, true)
      label.anchor.set(0.5, 0)
      label.position.set(x + width / 2, bottom + 4)
      this._labels.addChild(value, label)
    })
  }
}
