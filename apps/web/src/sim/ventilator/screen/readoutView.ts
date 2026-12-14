/**
 * 呼吸器の画面の測定値の欄(波形の右に縦一列。PC もスマホも)。値は readouts.ts が作る。
 * 臨床的に重要な値(BIG_READOUTS)は大きく 2 行(名前と上下限 / 値と単位)、補う値は小さく 1 行で下に出す。
 * 上下限は名前の行の右に小さく(複数社に共通の作法)。ホールドの結果は holdView.ts(測った直後だけ出す窓)
 */
import { Container, Graphics, type Text } from 'pixi.js'
import type { Translate } from '@/i18n'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { View } from '../types'
import type { VentLayout } from './layout'
import { BIG_READOUTS, MAIN_READOUTS, ventReadouts, type Readout } from './readouts'
import { VENT_THEME } from './ventTheme'

interface _Cell {
  root: Container
  big: boolean
  name: Text
  value: Text
  unit: Text
  limits: Text
}

function _set(text: Text, next: string): void {
  if (text.text !== next) text.text = next
}

export class ReadoutView extends Container {
  private readonly _cells: _Cell[]

  constructor(
    private readonly _spec: VentLayout,
    private readonly _t: Translate
  ) {
    super()
    const box = _spec.readouts
    const font = _spec.font
    const bigCount = MAIN_READOUTS.filter(([key]) => BIG_READOUTS.has(key)).length
    const smallRow = font.label + 10
    const smallTotal = smallRow * (MAIN_READOUTS.length - bigCount)
    const bigRow = (box.height - smallTotal) / bigCount
    let y = box.y
    this._cells = MAIN_READOUTS.map(([key, label]) => {
      const big = BIG_READOUTS.has(key)
      const root = new Container()
      root.position.set(box.x, y)
      if (big && y > box.y) {
        root.addChild(
          new Graphics()
            .moveTo(0, -2)
            .lineTo(box.width, -2)
            .stroke({ width: 1, color: VENT_THEME.border })
        )
      }
      const name = makeLabel(label, big ? font.label : font.small, VENT_THEME.dim, true)
      const limits = makeLabel('', font.small, VENT_THEME.faint)
      limits.anchor.set(1, 0)
      limits.position.set(box.width - 2, 2)
      const value = makeLabel('--', big ? font.big : font.label, VENT_THEME.text, true)
      value.position.set(big ? 2 : box.width * 0.45, big ? font.label - 2 : 0)
      const unit = makeLabel('', font.small, VENT_THEME.faint)
      root.addChild(name, limits, value, unit)
      this.addChild(root)
      y += big ? bigRow : smallRow
      return { root, big, name, value, unit, limits }
    })
  }

  update(view: View): void {
    const { main } = ventReadouts(view)
    main.forEach((r, i) => this._apply(this._cells[i]!, r))
  }

  private _apply(cell: _Cell, readout: Readout): void {
    cell.root.visible = !readout.absent
    _set(cell.value, readout.value)
    cell.value.style.fill = readout.hidden ? VENT_THEME.faint : VENT_THEME.text
    _set(cell.unit, readout.unit)
    const gap = cell.big ? 6 : 4
    cell.unit.position.set(
      cell.value.x + cell.value.width + gap,
      cell.value.y + cell.value.height - cell.unit.height - (cell.big ? 6 : 2)
    )
    _set(cell.limits, readout.limits)
    // 計算の問いの間に隠した値は、上下限の場所に印を出す
    if (readout.hidden) _set(cell.limits, this._t('(問いの間)'))
    const width = this._spec.readouts.width
    const room = width - cell.value.x - cell.value.width - gap
    const natural = cell.unit.width / cell.unit.scale.x
    cell.unit.scale.set(natural > room ? Math.max(0.6, room / natural) : 1)
  }
}
