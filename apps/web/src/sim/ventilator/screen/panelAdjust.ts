/**
 * 操作パネルの調整の区画: 選んだ項目の名前・値・範囲、スライダーと増減のボタン(数値)か選択肢のボタン(選ぶ項目)、
 * 確定と取消。確定するまでコアには送らない(panelModel.ts)
 */
import { Container, type Text } from 'pixi.js'
import type { Translate } from '@/i18n'
import { Button, makeLabel } from '@/sim/pacemaker/screen/widgets'
import { displayUnit, fieldLabel, formatField, optionLabel } from './fields'
import type { Box, ScreenLayout } from './layout'
import type { PanelModel } from './panelModel'
import { Slider } from './slider'
import { ValueUnit } from './valueUnit'
import { VENT_THEME } from './ventTheme'

interface _Regions {
  info: Box
  control: Box
  buttons: Box
}

function _regions(box: Box, kind: ScreenLayout): _Regions {
  const { width: w, height: h } = box
  if (kind === 'wide') {
    return {
      info: { x: 0, y: 0, width: 190, height: h },
      control: { x: 200, y: 0, width: w - 200 - 180, height: h },
      buttons: { x: w - 170, y: 0, width: 170, height: h }
    }
  }
  return {
    info: { x: 0, y: 0, width: w - 220, height: 64 },
    control: { x: 0, y: 72, width: w, height: h - 72 },
    buttons: { x: w - 210, y: 0, width: 210, height: 60 }
  }
}

function _setHint(text: Text, next: string): void {
  if (text.text !== next) text.text = next
}

export class PanelAdjust extends Container {
  private readonly _regions: _Regions
  private readonly _title: Text
  private readonly _value: ValueUnit
  private readonly _range: Text
  private readonly _hint: Text
  private readonly _number = new Container()
  private readonly _slider: Slider
  private readonly _options = new Container()
  private readonly _confirm: Button
  private readonly _cancel: Button
  private _optionKey = ''

  constructor(
    box: Box,
    kind: ScreenLayout,
    private readonly _font: { label: number; value: number; small: number },
    private readonly _model: PanelModel,
    private readonly _t: Translate
  ) {
    super()
    this.position.set(box.x, box.y)
    const r = (this._regions = _regions(box, kind))
    this._title = makeLabel('', _font.label, VENT_THEME.selected, true)
    this._title.position.set(r.info.x, r.info.y)
    // 数字は大きく、単位は小さく薄く(valueUnit.ts)
    this._value = new ValueUnit(_font.value + 4)
    this._value.position.set(r.info.x, r.info.y + _font.label + 10 + _font.value + 4)
    this._value.setMaxWidth(r.info.width)
    this._hint = makeLabel(
      _t('設定値の列から項目を選ぶと、ここで調整できます'),
      _font.label,
      VENT_THEME.faint
    )
    this._hint.position.set(r.control.x, r.control.y + 8)
    this._hint.style.wordWrap = true
    this._hint.style.wordWrapWidth = r.control.width
    const c = r.control
    const button = 52
    const minus = new Button({
      width: button,
      height: 48,
      text: '−',
      fontSize: 22,
      onPress: () => _model.bump(-1)
    })
    const plus = new Button({
      width: button,
      height: 48,
      text: '+',
      fontSize: 22,
      onPress: () => _model.bump(1)
    })
    minus.position.set(c.x, c.y)
    plus.position.set(c.x + c.width - button, c.y)
    this._slider = new Slider(c.width - button * 2 - 16, 48, ratio => this._slide(ratio))
    this._slider.position.set(c.x + button + 8, c.y)
    this._range = makeLabel('', _font.small, VENT_THEME.dim)
    this._range.position.set(c.x + button + 8, c.y + 54)
    this._number.addChild(minus, plus, this._slider, this._range)
    const b = r.buttons
    const stacked = kind === 'wide'
    const bw = stacked ? b.width : (b.width - 8) / 2
    const bh = stacked ? (b.height - 10) / 2 : b.height
    this._confirm = new Button({
      width: bw,
      height: bh,
      text: _t('確定'),
      variant: 'primary',
      fontSize: _font.label + 2,
      onPress: () => void _model.confirm()
    })
    this._cancel = new Button({
      width: bw,
      height: bh,
      text: _t('取消'),
      fontSize: _font.label,
      onPress: () => _model.cancel()
    })
    this._confirm.position.set(b.x + (stacked ? 0 : bw + 8), b.y)
    this._cancel.position.set(b.x, b.y + (stacked ? bh + 10 : 0))
    this.addChild(
      this._title,
      this._value,
      this._hint,
      this._number,
      this._options,
      this._confirm,
      this._cancel
    )
  }

  private _slide(ratio: number): void {
    const item = this._model.selectedItem()
    if (!item || item.spec.kind !== 'number') return
    this._model.setValue(item.spec.min + ratio * (item.spec.max - item.spec.min))
  }

  update(nppvType: string): void {
    const model = this._model
    const item = model.selectedItem()
    const pending = model.pendingCount() > 0
    this._confirm.setEnabled(pending)
    this._cancel.setEnabled(pending || item !== null)
    this._hint.visible = item === null
    _setHint(
      this._hint,
      this._t(
        model.section === 'alarms'
          ? '上限・下限を押すと、ここで調整できます'
          : '設定値の列から項目を選ぶと、ここで調整できます'
      )
    )
    this._number.visible = item?.spec.kind === 'number'
    this._options.visible = item?.spec.kind === 'choice'
    if (!item) {
      this._title.text = ''
      this._value.set('', '')
      return
    }
    const spec = item.spec
    this._title.text = fieldLabel(spec.field, this._t, nppvType)
    const unit = displayUnit(spec).unit
    const value = item.value === undefined ? '--' : formatField(spec, item.value, this._t)
    this._value.set(value, item.value === undefined ? '' : unit)
    this._value.setColor(item.pending ? VENT_THEME.pending : VENT_THEME.text)
    if (spec.kind === 'number') {
      const current = typeof item.value === 'number' ? item.value : spec.min
      this._slider.setRatio((current - spec.min) / (spec.max - spec.min))
      this._range.text = `${formatField(spec, spec.min, this._t)} – ${formatField(spec, spec.max, this._t)} ${unit}  (${this._t('刻み')} ${formatField({ ...spec, zero_off: false }, spec.step, this._t)})`
    } else {
      this._buildOptions(spec.field, spec.options, String(item.value))
    }
  }

  /** 選択肢のボタン(項目か値が変わったときだけ作り直す) */
  private _buildOptions(field: string, options: string[], current: string): void {
    const key = `${field}|${options.join(',')}|${current}`
    if (key === this._optionKey) return
    this._optionKey = key
    this._options.removeChildren().forEach(child => child.destroy({ children: true }))
    const c = this._regions.control
    const columns = Math.min(options.length, 4)
    const rows = Math.ceil(options.length / columns)
    const w = (c.width - 8 * (columns - 1)) / columns
    const h = Math.min(52, (c.height - 8 * (rows - 1)) / rows)
    options.forEach((option, i) => {
      const button = new Button({
        width: w,
        height: h,
        text: optionLabel(field, option, this._t),
        fontSize: this._font.label + 1,
        onPress: () => this._model.setValue(option)
      })
      button.setActive(option === current)
      button.position.set(c.x + (i % columns) * (w + 8), c.y + Math.floor(i / columns) * (h + 8))
      this._options.addChild(button)
    })
  }
}
