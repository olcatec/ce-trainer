/**
 * ホールドの結果の窓(Pplat・Cstat・Rinsp・PEEPi・PEEPtot・P0.1。波形の上に重ねる)と、開けるボタン。
 * 出すかは holdPopup.ts が決める。値は readouts.ts(計算の問いの間に隠す処理もそこ)。
 * 「不安定」「(問いの間)」の印は名前の行に置き、欄の幅に収まらなければ縮める
 */
import { Container, Graphics, type Text } from 'pixi.js'
import type { Translate } from '@/i18n'
import { Button, makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { View } from '../types'
import { hasHoldValues, HoldPopupState } from './holdPopup'
import { MIN_TOUCH, type VentLayout } from './layout'
import { widenHitArea } from './parts'
import { HOLD_READOUTS, ventReadouts } from './readouts'
import { VENT_THEME } from './ventTheme'

interface _Cell {
  root: Container
  width: number
  name: Text
  mark: Text
  value: Text
  unit: Text
}

const _COLUMNS = 3

function _set(text: Text, next: string): void {
  if (text.text !== next) text.text = next
}

export class HoldView extends Container {
  private readonly _state = new HoldPopupState()
  private readonly _window = new Container()
  private readonly _open: Button
  private readonly _cells: _Cell[]
  private _tick = 0

  constructor(
    spec: VentLayout,
    private readonly _t: Translate
  ) {
    super()
    const box = spec.holdPopup
    const font = spec.font
    this._window.addChild(
      new Graphics()
        .roundRect(box.x, box.y, box.width, box.height, 10)
        .fill(VENT_THEME.card)
        .stroke({ width: 2, color: VENT_THEME.selected })
    )
    const title = makeLabel(_t('ホールドの結果'), font.label, VENT_THEME.selected, true)
    title.position.set(box.x + 12, box.y + 8)
    const close = new Button({
      width: 44,
      height: 36,
      text: '×',
      fontSize: font.label + 4,
      onPress: () => this._toggle()
    })
    close.position.set(box.x + box.width - 52, box.y + 6)
    // CSS で縮んで出るので、当たりの範囲を指で押せる大きさに広げる
    widenHitArea(close, 44, 36, MIN_TOUCH[spec.kind])
    this._window.addChild(title, close)
    const top = box.y + 50
    const cw = (box.width - 24) / _COLUMNS
    const ch = (box.y + box.height - 8 - top) / Math.ceil(HOLD_READOUTS.length / _COLUMNS)
    this._cells = HOLD_READOUTS.map(([, label], i) => {
      const root = new Container()
      root.position.set(box.x + 12 + (i % _COLUMNS) * cw, top + Math.floor(i / _COLUMNS) * ch)
      const name = makeLabel(label, font.small, VENT_THEME.dim, true)
      const mark = makeLabel('', font.small - 1, VENT_THEME.unstable, true)
      mark.position.set(name.width + 6, 0)
      const value = makeLabel('--', font.value, VENT_THEME.text, true)
      value.position.set(0, font.small + 2)
      const unit = makeLabel('', font.small - 2, VENT_THEME.faint)
      root.addChild(name, mark, value, unit)
      this._window.addChild(root)
      return { root, width: cw - 8, name, mark, value, unit }
    })
    this._open = new Button({
      width: 168,
      height: 34,
      text: _t('ホールドの結果'),
      fontSize: font.small,
      onPress: () => this._toggle()
    })
    this._open.position.set(box.x + box.width - 172, box.y + box.height - 38)
    this._window.visible = false
    this._open.visible = false
    this.addChild(this._open, this._window)
  }

  private _toggle(): void {
    this._state.toggle(this._tick)
    this._window.visible = this._state.open
  }

  update(view: View): void {
    this._tick = view.tick
    this._state.update(view)
    this._window.visible = this._state.open
    this._open.visible = !this._state.open && hasHoldValues(view.measured)
    if (!this._state.open) return
    const { hold } = ventReadouts(view)
    hold.forEach((readout, i) => {
      const cell = this._cells[i]!
      _set(cell.value, readout.value)
      cell.value.style.fill = readout.hidden ? VENT_THEME.faint : VENT_THEME.text
      _set(cell.unit, readout.unit)
      cell.unit.position.set(
        cell.value.width + 4,
        cell.value.y + cell.value.height - cell.unit.height - 3
      )
      const mark = readout.hidden
        ? this._t('(問いの間)')
        : readout.unstable
          ? this._t('不安定')
          : ''
      _set(cell.mark, mark)
      cell.mark.style.fill = readout.hidden ? VENT_THEME.faint : VENT_THEME.unstable
      // 欄の幅に収める(名前の横に置き、はみ出すなら縮める)
      const room = cell.width - cell.mark.x
      const natural = cell.mark.width / cell.mark.scale.x
      cell.mark.scale.set(natural > room ? Math.max(0.5, room / natural) : 1)
      const unitRoom = cell.width - cell.unit.x
      const unitNatural = cell.unit.width / cell.unit.scale.x
      cell.unit.scale.set(unitNatural > unitRoom ? Math.max(0.5, unitRoom / unitNatural) : 1)
    })
  }
}
