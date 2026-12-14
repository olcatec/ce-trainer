/**
 * 呼吸器の画面の測定値の欄(波形の右に縦一列。PC もスマホも)。値は readouts.ts が作る。
 * 臨床的に重要な値(BIG_READOUTS)は大きく 2 行(名前と上下限 / 値と単位)、補う値は小さく 1 行で下に出す。
 * 上下限は名前の行の右に小さく(複数社に共通の作法)。ホールドの結果は holdView.ts(測った直後だけ出す窓)。
 * 操作パネルの区画を開いて欄が低いとき(layout.ts の readoutStyle が inline)は、重要な値だけを 1 行ずつ
 * (左に名前と上下限・右に値と単位)にして、補う値は出さない(2026-12-14 オーナー指示: 低くしても重要な値は読める大きさで)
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
  /** 出さない(inline のときの補う値) */
  dropped: boolean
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
    const inline = _spec.readoutStyle === 'inline'
    const bigCount = MAIN_READOUTS.filter(([key]) => BIG_READOUTS.has(key)).length
    const smallRow = font.label + 10
    const smallTotal = inline ? 0 : smallRow * (MAIN_READOUTS.length - bigCount)
    const bigRow = (box.height - smallTotal) / bigCount
    /** inline の値の左端(左に名前と上下限) */
    const valueX = Math.round(box.width * 0.4)
    let y = box.y
    this._cells = MAIN_READOUTS.map(([key, label]) => {
      const big = BIG_READOUTS.has(key)
      const dropped = inline && !big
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
      const value = makeLabel('--', big ? font.big : font.label, VENT_THEME.text, true)
      if (inline) {
        // 1 行: 名前の下に上下限・値は行の縦の中ほど
        name.position.set(2, 2)
        limits.position.set(2, font.label + 4)
        value.anchor.set(0, 0.5)
        value.position.set(valueX, bigRow / 2)
      } else {
        limits.anchor.set(1, 0)
        limits.position.set(box.width - 2, 2)
        value.position.set(big ? 2 : box.width * 0.45, big ? font.label - 2 : 0)
      }
      const unit = makeLabel('', font.small, VENT_THEME.faint)
      root.addChild(name, limits, value, unit)
      root.visible = !dropped
      this.addChild(root)
      if (!dropped) y += big ? bigRow : smallRow
      return { root, big, dropped, name, value, unit, limits }
    })
  }

  update(view: View): void {
    const { main } = ventReadouts(view)
    main.forEach((r, i) => this._apply(this._cells[i]!, r))
  }

  private _apply(cell: _Cell, readout: Readout): void {
    cell.root.visible = !readout.absent && !cell.dropped
    _set(cell.value, readout.value)
    cell.value.style.fill = readout.hidden ? VENT_THEME.faint : VENT_THEME.text
    _set(cell.unit, readout.unit)
    const gap = cell.big ? 6 : 4
    const valueBottom = cell.value.y + cell.value.height * (1 - cell.value.anchor.y)
    cell.unit.position.set(
      cell.value.x + cell.value.width + gap,
      valueBottom - cell.unit.height - (cell.big ? 6 : 2)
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
