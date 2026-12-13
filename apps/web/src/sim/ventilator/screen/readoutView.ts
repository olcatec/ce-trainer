/**
 * 呼吸器の画面の測定値の欄(上)とホールドの結果の欄(下)。値は readouts.ts が作る。
 * 測定値のそばにアラームの上限 / 下限を小さく出す(複数社に共通の作法)。ホールドの結果の「不安定」は印と文で出す
 */
import { Container, Graphics, type Text } from 'pixi.js'
import type { Translate } from '@/i18n'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { View } from '../types'
import type { VentLayout } from './layout'
import { HOLD_READOUTS, MAIN_READOUTS, ventReadouts, type Readout } from './readouts'
import { VENT_THEME } from './ventTheme'

interface _Cell {
  root: Container
  value: Text
  unit: Text
  limits: Text
  mark: Text
}

function _set(text: Text, next: string): void {
  if (text.text !== next) text.text = next
}

export class ReadoutView extends Container {
  private readonly _main: _Cell[]
  private readonly _hold: _Cell[]

  constructor(
    private readonly _spec: VentLayout,
    private readonly _t: Translate
  ) {
    super()
    const box = _spec.readouts
    const mainHeight = Math.round(box.height * box.mainShare)
    this._main = this._grid(MAIN_READOUTS, box.x, box.y, box.width, mainHeight, box.columns, 1)
    const holdY = box.y + mainHeight + 4
    const line = new Graphics()
      .moveTo(box.x, holdY - 2)
      .lineTo(box.x + box.width, holdY - 2)
      .stroke({ width: 1, color: VENT_THEME.border })
    this.addChild(line)
    const title = makeLabel(_t('ホールドの結果'), _spec.font.small, VENT_THEME.faint)
    title.position.set(box.x, holdY)
    this.addChild(title)
    const gridY = holdY + _spec.font.small + 4
    const holdHeight = box.y + box.height - gridY
    this._hold = this._grid(
      HOLD_READOUTS,
      box.x,
      gridY,
      box.width,
      holdHeight,
      box.holdColumns,
      0.7
    )
  }

  private _grid(
    defs: typeof MAIN_READOUTS,
    x: number,
    y: number,
    width: number,
    height: number,
    columns: number,
    scale: number
  ): _Cell[] {
    const rows = Math.ceil(defs.length / columns)
    const cw = width / columns
    const ch = height / rows
    const font = this._spec.font
    return defs.map(([, label], i) => {
      const root = new Container()
      root.position.set(x + (i % columns) * cw, y + Math.floor(i / columns) * ch)
      const name = makeLabel(label, font.label, VENT_THEME.dim, true)
      const limits = makeLabel('', font.small, VENT_THEME.faint)
      limits.position.set(name.width + 6, 2)
      const valueSize = Math.round(font.value * scale)
      const value = makeLabel('--', valueSize, VENT_THEME.text, true)
      value.position.set(2, font.label)
      const unit = makeLabel('', font.small, VENT_THEME.faint)
      const mark = makeLabel('', font.small, VENT_THEME.unstable, true)
      root.addChild(name, limits, value, unit, mark)
      this.addChild(root)
      return { root, value, unit, limits, mark }
    })
  }

  update(view: View): void {
    const { main, hold } = ventReadouts(view)
    main.forEach((r, i) => this._apply(this._main[i]!, r))
    hold.forEach((r, i) => this._apply(this._hold[i]!, r))
  }

  private _apply(cell: _Cell, readout: Readout): void {
    cell.root.visible = !readout.absent
    _set(cell.value, readout.value)
    cell.value.style.fill = readout.hidden ? VENT_THEME.faint : VENT_THEME.text
    _set(cell.unit, readout.unit)
    cell.unit.position.set(
      cell.value.x + cell.value.width + 4,
      cell.value.y + cell.value.height - cell.unit.height - 3
    )
    _set(cell.limits, readout.limits)
    const mark = readout.hidden ? this._t('(問いの間)') : readout.unstable ? this._t('不安定') : ''
    _set(cell.mark, mark)
    cell.mark.style.fill = readout.hidden ? VENT_THEME.faint : VENT_THEME.unstable
    cell.mark.position.set(cell.unit.x + cell.unit.width + 6, cell.unit.y)
  }
}
