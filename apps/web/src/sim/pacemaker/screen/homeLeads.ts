/** ホームの左のカード: リードの測定値(自動測定の値と推移・今回の手動の測定)と、テストへの入口 */
import { Container, Graphics, type Text } from 'pixi.js'
import { formatMillivolts, formatPulseWidth, formatVolts } from '../format'
import type { DeviceHistory } from '../scenarioDoc'
import type { Chamber, View } from '../types'
import type { Translate } from './actions'
import { THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

const _CHAMBERS: readonly Chamber[] = ['a', 'v']
const _COLUMNS: Record<Chamber, number> = { a: 196, v: 358 }
const _ROW = 32

/** 値の推移の小さな折れ線。最後の点に印を付ける */
function _sparkline(values: number[], width: number, height: number, color: number): Graphics {
  const g = new Graphics()
  if (values.length < 2) return g
  const min = Math.min(...values)
  const span = Math.max(...values) - min || 1
  const point = (index: number): [number, number] => [
    (index * width) / (values.length - 1),
    height - ((values[index] ?? min) - min) * (height / span)
  ]
  values.forEach((_, index) => {
    const [x, y] = point(index)
    if (index === 0) g.moveTo(x, y)
    else g.lineTo(x, y)
  })
  g.stroke({ width: 1.5, color, alpha: 0.9 })
  const [x, y] = point(values.length - 1)
  return g.circle(x, y, 2.5).fill(color)
}

export interface LeadsActions {
  openTest(chamber: Chamber): void
  openSensing(chamber: Chamber): void
}

export class LeadsCard extends Container {
  private readonly _t: Translate
  /** 今回の手動の測定(閾値・波高)の欄 */
  private readonly _manual: Partial<
    Record<Chamber, { threshold: Text; thresholdWidth: Text; sensing: Text }>
  > = {}

  constructor(
    width: number,
    height: number,
    view: View,
    history: DeviceHistory | null,
    t: Translate,
    actions: LeadsActions
  ) {
    super()
    this._t = t
    const title = makeLabel(t('リードの測定値'), 15, THEME.text, true)
    title.position.set(20, 16)
    const note = makeLabel(t('折れ線は自動測定の推移(古い順)'), 11, THEME.faint)
    note.anchor.set(1, 0)
    note.position.set(width - 20, 20)
    this.addChild(makeCard(width, height), title, note)
    const rows = [
      t('閾値(自動測定)'),
      t('波高(自動測定)'),
      t('リード抵抗'),
      t('今回の閾値'),
      t('今回の波高')
    ]
    rows.forEach((label, index) => {
      const name = makeLabel(label, 13, THEME.dim)
      name.position.set(20, 74 + index * _ROW)
      this.addChild(name)
    })
    for (const chamber of _CHAMBERS) {
      if (chamber === 'a' && !view.has_a_lead) continue
      this._buildColumn(chamber, height, view, history, actions)
    }
    this.update(view)
  }

  private _buildColumn(
    chamber: Chamber,
    height: number,
    view: View,
    history: DeviceHistory | null,
    actions: LeadsActions
  ): void {
    const t = this._t
    const x = _COLUMNS[chamber]
    const head = makeLabel(chamber === 'a' ? t('心房') : t('心室'), 13, THEME.text, true)
    head.position.set(x, 48)
    this.addChild(head)
    const cell = (
      row: number,
      text: string,
      values: number[] = [],
      color: number = THEME.text
    ): Text => {
      const value = makeLabel(text, 16, color, true)
      value.position.set(x, 72 + row * _ROW)
      const line = _sparkline(values, 54, 18, THEME.accentText)
      line.position.set(x + 84, 74 + row * _ROW)
      this.addChild(value, line)
      return value
    }
    /** 閾値の下に、そのパルス幅を小さく並べる(閾値はパルス幅で変わるため、必ず併記する) */
    const width = (row: number, text: string): Text => {
      const label = makeLabel(text, 11, THEME.dim)
      label.position.set(x, 72 + row * _ROW + 19)
      this.addChild(label)
      return label
    }
    const trend = history?.leads[chamber]
    const threshold = trend?.threshold_cv ?? []
    const sensing = trend?.sensing_uv ?? []
    const impedance = trend?.impedance_ohm ?? []
    const last = threshold[threshold.length - 1]
    const lastSensing = sensing[sensing.length - 1]
    cell(
      0,
      last === undefined ? t('なし') : formatVolts(last),
      threshold,
      last === undefined ? THEME.faint : THEME.text
    )
    // 自動測定は、植え込みの設定のパルス幅で測る
    if (last !== undefined) width(0, formatPulseWidth(view.permanent[`${chamber}_pulse_width_us`]))
    cell(
      1,
      lastSensing === undefined ? t('測定なし') : formatMillivolts(lastSensing),
      sensing,
      lastSensing === undefined ? THEME.faint : THEME.text
    )
    cell(
      2,
      `${impedance[impedance.length - 1] ?? view[`${chamber}_impedance_ohm`] ?? '—'} Ω`,
      impedance
    )
    this._manual[chamber] = {
      threshold: cell(3, ''),
      thresholdWidth: width(3, ''),
      sensing: cell(4, '')
    }

    const buttons: [string, () => void][] = [
      [t('閾値を測る'), () => actions.openTest(chamber)],
      [t('波高を測る'), () => actions.openSensing(chamber)]
    ]
    buttons.forEach(([text, onRelease], index) => {
      const button = new Button({
        width: 150,
        height: 40,
        text,
        variant: index === 0 ? 'primary' : 'default',
        onRelease
      })
      button.position.set(x - 4, height - 96 + index * 46)
      this.addChild(button)
    })
  }

  update(view: View): void {
    for (const chamber of _CHAMBERS) {
      const cells = this._manual[chamber]
      if (!cells) continue
      const threshold = view[`reported_${chamber}_threshold_cv`]
      const sensing = view[`measured_${chamber}_uv`]
      const pulseWidth = view[`reported_${chamber}_pulse_width_us`]
      cells.threshold.text = threshold === null ? this._t('未測定') : formatVolts(threshold)
      cells.thresholdWidth.text =
        threshold === null || pulseWidth === null ? '' : formatPulseWidth(pulseWidth)
      cells.threshold.style.fill = threshold === null ? THEME.faint : THEME.warn
      cells.sensing.text = sensing === null ? this._t('未測定') : formatMillivolts(sensing)
      cells.sensing.style.fill = sensing === null ? THEME.faint : THEME.warn
    }
  }
}
