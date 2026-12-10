/**
 * 恒久の設定の画面。ホームから開く(閾値テストの画面とは別の動線)。
 * 左: 設定の項目。右: まだ送っていない変更の一覧(いまの値 → 新しい値)と、プログラム・取り消し・戻る。
 * 変えた値は「プログラム」を押すまで機器へ送らない。
 */
import { Container, type Text } from 'pixi.js'
import { formatMillivolts, formatPulseWidth, formatVolts } from '../format'
import {
  MODES,
  SINGLE_CHAMBER_MODES,
  type Mode,
  type Settings,
  type SettingsChange,
  type View
} from '../types'
import type { ScreenActions, Translate } from './actions'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel, Stepper } from './widgets'

type Range = readonly [min: number, max: number, step: number]

interface Field {
  key: keyof SettingsChange
  title: string
  stepper: Stepper
  format: (value: number) => string
}

const _SIDE = 384
const _STEPPER = 236
const _MAX_LINES = 6
const _millis = (value: number) => `${value} ms`

export class ParamsView extends Container {
  private readonly _fields: Field[]
  private readonly _modes: readonly Mode[]
  private readonly _lines: Text[]
  private readonly _program: Button
  private readonly _cancel: Button
  private readonly _back: Button
  private readonly _t: Translate
  private _permanent: Settings

  constructor(view: View, t: Translate, actions: ScreenActions, onBack: () => void) {
    super()
    this._t = t
    this._permanent = view.permanent
    this._modes = view.has_a_lead ? MODES : SINGLE_CHAMBER_MODES
    const { pad, cards } = LAYOUT
    const mainWidth = SCREEN.width - pad * 3 - _SIDE
    const perMinute = (value: number) => t('{value} /分', { value })
    const field = (
      key: keyof SettingsChange,
      title: string,
      range: Range,
      format: (value: number) => string
    ): Field => {
      const stepper = new Stepper({
        title,
        width: _STEPPER,
        value: this._value(view.permanent, key),
        min: range[0],
        max: range[1],
        step: range[2],
        format,
        onChange: () => this._refresh(false)
      })
      return { key, title, stepper, format }
    }
    const general = [
      field('mode', t('モード'), [0, this._modes.length - 1, 1], index => this._modes[index] ?? ''),
      field('lower_rate_bpm', t('レート'), [30, 150, 5], perMinute),
      ...(view.has_a_lead ? [field('av_delay_ms', t('房室遅延'), [30, 350, 10], _millis)] : [])
    ]
    const atrial = [
      field('a_amplitude_cv', t('出力'), [25, 750, 25], formatVolts),
      field('a_pulse_width_us', t('パルス幅'), [100, 1500, 100], formatPulseWidth),
      field('a_sensitivity_uv', t('感度'), [100, 5000, 100], formatMillivolts)
    ]
    const ventricular = [
      field('v_amplitude_cv', t('出力'), [25, 750, 25], formatVolts),
      field('v_pulse_width_us', t('パルス幅'), [100, 1500, 100], formatPulseWidth),
      field('v_sensitivity_uv', t('感度'), [500, 10_000, 500], formatMillivolts)
    ]
    // 心房リードが無ければ、心房の行は出さない
    const rows: [string, Field[]][] = view.has_a_lead
      ? [
          [t('基本'), general],
          [t('心房'), atrial],
          [t('心室'), ventricular]
        ]
      : [
          [t('基本'), general],
          [t('心室'), ventricular]
        ]

    const main = new Container()
    const title = makeLabel(t('恒久の設定'), 17, THEME.text, true)
    title.position.set(20, 20)
    main.addChild(makeCard(mainWidth, cards.height), title)
    rows.forEach(([label, items], rowIndex) => {
      const y = 60 + rowIndex * 88
      const name = makeLabel(label, 14, THEME.dim, true)
      name.position.set(20, y + 30)
      main.addChild(name)
      items.forEach((item, column) => {
        item.stepper.position.set(96 + column * (_STEPPER + 16), y)
        main.addChild(item.stepper)
      })
    })
    this._fields = rows.flatMap(([, items]) => items)

    const side = new Container()
    side.x = mainWidth + pad
    const sideTitle = makeLabel(t('まだ送っていない変更'), 15, THEME.text, true)
    sideTitle.position.set(20, 18)
    this._lines = Array.from({ length: _MAX_LINES }, (_, index) => {
      const line = makeLabel('', 14, THEME.warn, true)
      line.position.set(20, 54 + index * 24)
      return line
    })
    const inner = _SIDE - 24
    this._cancel = new Button({
      width: 116,
      height: 44,
      text: t('取り消し'),
      onRelease: () => {
        for (const item of this._fields)
          item.stepper.setValue(this._value(this._permanent, item.key))
        this._refresh(false)
      }
    })
    this._cancel.position.set(12, cards.height - 112)
    this._program = new Button({
      width: inner - 128,
      height: 44,
      text: t('プログラム'),
      variant: 'primary',
      onRelease: () => actions.program(this._changes())
    })
    this._program.position.set(12 + 128, cards.height - 112)
    this._back = new Button({
      width: inner,
      height: 44,
      text: t('ホームへ戻る'),
      onRelease: onBack
    })
    this._back.position.set(12, cards.height - 56)
    side.addChild(makeCard(_SIDE, cards.height), sideTitle, ...this._lines)
    side.addChild(this._cancel, this._program, this._back)

    this.addChild(main, side)
    this._refresh(false)
  }

  /** 設定の値を、増減つきの値で扱う数にする(モードは一覧の中の位置) */
  private _value(settings: Settings, key: keyof SettingsChange): number {
    return key === 'mode' ? Math.max(0, this._modes.indexOf(settings.mode)) : settings[key]
  }

  /** 恒久の設定と違う項目だけを集める */
  private _changes(): SettingsChange {
    const change: SettingsChange = {}
    for (const { key, stepper } of this._fields) {
      if (stepper.value === this._value(this._permanent, key)) continue
      if (key === 'mode') {
        const mode = this._modes[stepper.value]
        if (mode) change.mode = mode
      } else {
        change[key] = stepper.value
      }
    }
    return change
  }

  private _refresh(testing: boolean): void {
    const changed = this._fields.filter(
      item => item.stepper.value !== this._value(this._permanent, item.key)
    )
    for (const item of this._fields) {
      const old = this._value(this._permanent, item.key)
      item.stepper.setPending(
        item.stepper.value !== old,
        this._t('いま {value}', { value: item.format(old) })
      )
      item.stepper.setEnabled(!testing)
    }
    // いまの値 → 新しい値。心房と心室で同じ名前の項目は、部屋の文字を頭に付ける
    const texts = changed.map(item => {
      const prefix = item.key.startsWith('a_') ? 'A ' : item.key.startsWith('v_') ? 'V ' : ''
      const old = item.format(this._value(this._permanent, item.key))
      return `${prefix}${item.title}   ${old}  →  ${item.format(item.stepper.value)}`
    })
    if (texts.length > _MAX_LINES) {
      texts.splice(
        _MAX_LINES - 1,
        texts.length,
        this._t('ほか {count} 件', { count: texts.length - _MAX_LINES + 1 })
      )
    }
    this._lines.forEach((line, index) => {
      line.text = texts[index] ?? (index === 0 ? this._t('変更はありません') : '')
      line.style.fill = texts.length > 0 ? THEME.warn : THEME.faint
    })
    this._program.setEnabled(!testing && changed.length > 0)
    this._cancel.setEnabled(!testing && changed.length > 0)
  }

  update(view: View): void {
    // 送っていない変更はそのまま残し、変えていない項目だけ恒久の設定に合わせる
    for (const item of this._fields) {
      const untouched = item.stepper.value === this._value(this._permanent, item.key)
      if (untouched) item.stepper.setValue(this._value(view.permanent, item.key))
    }
    this._permanent = view.permanent
    this._refresh(view.test !== null)
  }
}
