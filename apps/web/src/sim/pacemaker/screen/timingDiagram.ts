/**
 * タイミングの図。1 周期を横に描き、AV・PV ディレイ、PVARP と PVAB、VRP、ARP、上限レートの位置を示す。
 * まだ送っていない値でも描き直せる(変えた値がどう効くかを見るため)
 */
import { Container, Graphics, type Text } from 'pixi.js'
import { isDual, type Mode } from '../types'
import type { Translate } from './actions'
import { THEME } from './theme'
import { makeLabel } from './widgets'

export interface TimingValues {
  mode: Mode
  lower_rate_bpm: number
  upper_rate_bpm: number
  av_delay_ms: number
  pv_delay_ms: number
  pvarp_ms: number
  pvab_ms: number
  vrp_ms: number
  arp_ms: number
}

const _LEFT = 70
const _ROW = { a: 34, v: 104 } as const

export class TimingDiagram extends Container {
  private readonly _g = new Graphics()
  private readonly _labels = new Container()
  private readonly _width: number
  private readonly _t: Translate

  constructor(width: number, t: Translate) {
    super()
    this._width = width
    this._t = t
    const a = makeLabel(t('心房'), 12, THEME.dim, true)
    a.position.set(0, _ROW.a - 8)
    const v = makeLabel(t('心室'), 12, THEME.dim, true)
    v.position.set(0, _ROW.v - 8)
    this.addChild(this._g, this._labels, a, v)
  }

  private _text(text: string, x: number, y: number, color: number = THEME.dim): Text {
    const label = makeLabel(text, 11, color, true)
    label.anchor.set(0.5, 0)
    label.position.set(x, y)
    this._labels.addChild(label)
    return label
  }

  draw(values: TimingValues): void {
    const g = this._g.clear()
    for (const child of this._labels.removeChildren()) child.destroy()
    const dual = isDual(values.mode)
    const usesA = dual || values.mode === 'AAI' || values.mode === 'AOO'
    const usesV = dual || values.mode === 'VVI' || values.mode === 'VOO'
    const lower = Math.round(60_000 / values.lower_rate_bpm)
    const av = dual ? values.av_delay_ms : 0
    const total = lower + av + 120
    const x = (ms: number) => _LEFT + (ms * (this._width - _LEFT - 10)) / total
    const band = (row: number, from: number, to: number, color: number, label: string) => {
      g.roundRect(x(from), row - 10, x(to) - x(from), 20, 5).fill({ color, alpha: 0.28 })
      this._text(label, (x(from) + x(to)) / 2, row - 6, THEME.text)
    }
    const event = (row: number, at: number, label: string, color: number) => {
      g.moveTo(x(at), row - 18)
        .lineTo(x(at), row + 18)
        .stroke({ width: 3, color })
      this._text(label, x(at), row + 20, color)
    }
    // 目盛り(200 ms ごと)
    for (let ms = 0; ms <= total; ms += 200) {
      g.moveTo(x(ms), 8).lineTo(x(ms), 150).stroke({ width: 1, color: THEME.gridMinor })
    }
    if (usesA) {
      event(_ROW.a, 0, 'A', THEME.marker)
      event(_ROW.a, lower, 'A', THEME.marker)
      if (dual) {
        band(_ROW.a, av, av + values.pvarp_ms, THEME.accentText, 'PVARP')
        // PVAB は PVARP の頭に濃く重ね、名前は帯の上に出す(何も感知しない間)
        g.roundRect(x(av), _ROW.a - 10, x(av + values.pvab_ms) - x(av), 20, 5).fill({
          color: THEME.accentText,
          alpha: 0.55
        })
        this._text('PVAB', x(av + values.pvab_ms / 2), _ROW.a - 26, THEME.accentText)
      } else band(_ROW.a, 0, values.arp_ms, THEME.accentText, 'ARP')
    }
    if (usesV) {
      event(_ROW.v, av, 'V', THEME.marker)
      event(_ROW.v, lower + av, 'V', THEME.marker)
      band(_ROW.v, av, av + values.vrp_ms, THEME.egm, 'VRP')
    }
    if (dual) {
      // AV(心房ペースの後)と PV(心房センスの後)の長さを、心房と心室の間に並べる
      const bracket = (y: number, length: number, label: string, color: number) => {
        g.moveTo(x(0), y).lineTo(x(length), y).stroke({ width: 2, color })
        g.moveTo(x(length), y - 5)
          .lineTo(x(length), y + 5)
          .stroke({ width: 2, color })
        this._text(label, x(length) + 34, y - 7, color)
      }
      bracket(60, values.av_delay_ms, `AV ${values.av_delay_ms}`, THEME.warn)
      bracket(74, values.pv_delay_ms, `PV ${values.pv_delay_ms}`, THEME.ecg)
      // 上限レート: 前の心室の出来事から、これより早くは心室を刺激しない
      const upper = av + Math.round(60_000 / values.upper_rate_bpm)
      for (let y = _ROW.v - 22; y < _ROW.v + 22; y += 8) {
        g.moveTo(x(upper), y)
          .lineTo(x(upper), y + 4)
          .stroke({ width: 2, color: THEME.danger })
      }
      this._text(
        this._t('上限 {value} ms', { value: upper - av }),
        x(upper),
        _ROW.v + 20,
        THEME.danger
      )
    }
    this._text(
      this._t('下限レートの周期 {value} ms', { value: lower }),
      x(lower / 2),
      136,
      THEME.dim
    )
  }
}
