/** キャンバスの中の部品(文字・ボタン・増減つきの値・カード・切り替え) */
import { Container, Graphics, Text } from 'pixi.js'
import { clamp } from '../format'
import { FONT, LAYOUT, THEME } from './theme'

export function makeLabel(text: string, size = 16, color: number = THEME.text, bold = false): Text {
  return new Text({
    text,
    style: { fontFamily: FONT, fontSize: size, fill: color, fontWeight: bold ? '700' : '400' }
  })
}

/** 角の丸いカード */
export function makeCard(width: number, height: number, fill: number = THEME.card): Graphics {
  return new Graphics()
    .roundRect(0, 0, width, height, LAYOUT.radius)
    .fill(fill)
    .stroke({ width: 1, color: THEME.border })
}

export type ButtonVariant = 'default' | 'primary' | 'danger'

const _FILL: Record<ButtonVariant, readonly [number, number]> = {
  default: [THEME.button, THEME.buttonDown],
  primary: [THEME.accent, THEME.accentDown],
  danger: [THEME.danger, THEME.dangerDown]
}

export interface ButtonOptions {
  width: number
  height: number
  text: string
  variant?: ButtonVariant
  fontSize?: number
  /** 押したとき */
  onPress?: () => void
  /** 離したとき(ボタンの外で離しても呼ぶ) */
  onRelease?: () => void
}

export class Button extends Container {
  private readonly _bg = new Graphics()
  private readonly _text: Text
  private readonly _options: ButtonOptions
  private _enabled = true
  private _down = false
  private _active = false

  constructor(options: ButtonOptions) {
    super()
    this._options = options
    this._text = makeLabel(options.text, options.fontSize ?? 15, THEME.text, true)
    this._text.anchor.set(0.5)
    this._text.position.set(options.width / 2, options.height / 2)
    this.addChild(this._bg, this._text)
    this.eventMode = 'static'
    this.cursor = 'pointer'
    this.on('pointerdown', () => this._setDown(true))
    this.on('pointerup', () => this._setDown(false))
    this.on('pointerupoutside', () => this._setDown(false))
    this._draw()
  }

  private _setDown(down: boolean): void {
    if (!this._enabled || this._down === down) return
    this._down = down
    this._draw()
    if (down) this._options.onPress?.()
    else this._options.onRelease?.()
  }

  private _draw(): void {
    const { width, height, variant } = this._options
    const [base, pressed] = _FILL[variant ?? 'default']
    const fill = !this._enabled ? THEME.disabled : this._down ? pressed : base
    this._bg
      .clear()
      .roundRect(0, 0, width, height, Math.min(12, height / 2))
      .fill(fill)
    if (this._active) this._bg.stroke({ width: 3, color: THEME.warn })
    else if (!variant || variant === 'default') this._bg.stroke({ width: 1, color: THEME.border })
    this._text.alpha = this._enabled ? 1 : 0.4
  }

  setEnabled(enabled: boolean): void {
    if (this._enabled === enabled) return
    if (!enabled && this._down) this._setDown(false)
    this._enabled = enabled
    this.cursor = enabled ? 'pointer' : 'default'
    this._draw()
  }

  /** 目立たせる(テスト中など) */
  setActive(active: boolean): void {
    if (this._active === active) return
    this._active = active
    this._draw()
  }

  setText(text: string): void {
    this._text.text = text
  }
}

export interface StepperOptions {
  title: string
  width: number
  value: number
  min: number
  max: number
  step: number
  format: (value: number) => string
  onChange?: (value: number) => void
}

/** 題と値と [−][+]。値の下に、ひとことの注記を出せる */
export class Stepper extends Container {
  private readonly _options: StepperOptions
  private readonly _valueText: Text
  private readonly _title: Text
  private readonly _note: Text
  private readonly _minus: Button
  private readonly _plus: Button
  private _value: number
  private _step: number
  private _highlight = false
  private _enabled = true

  constructor(options: StepperOptions) {
    super()
    this._options = options
    this._value = options.value
    this._step = options.step
    const { width } = options
    this._title = makeLabel(options.title, 12, THEME.dim)
    const title = this._title
    const track = new Graphics().roundRect(0, 20, width, 40, 12).fill(THEME.cardRaised)
    this._minus = new Button({
      width: 40,
      height: 40,
      text: '−',
      fontSize: 18,
      onPress: () => this._bump(-1)
    })
    this._plus = new Button({
      width: 40,
      height: 40,
      text: '+',
      fontSize: 18,
      onPress: () => this._bump(1)
    })
    this._minus.position.set(0, 20)
    this._plus.position.set(width - 40, 20)
    this._valueText = makeLabel(options.format(options.value), 19, THEME.text, true)
    this._valueText.anchor.set(0.5)
    this._valueText.position.set(width / 2, 40)
    this._note = makeLabel('', 11, THEME.warn)
    this._note.anchor.set(0.5, 0)
    this._note.position.set(width / 2, 63)
    this.addChild(title, track, this._minus, this._plus, this._valueText, this._note)
  }

  private _bump(direction: number): void {
    const { min, max } = this._options
    const next = clamp(this._value + direction * this._step, min, max)
    if (next === this._value) return
    this.setValue(next)
    this._options.onChange?.(next)
  }

  get value(): number {
    return this._value
  }

  /** 値を変える(onChange は呼ばない) */
  setValue(value: number): void {
    this._value = value
    this._valueText.text = this._options.format(value)
  }

  setTitle(title: string): void {
    this._title.text = title
  }

  /** 増減の幅を変える */
  setStep(step: number): void {
    this._step = step
  }

  /** まだ送っていない変更として目立たせる。`note` は値の下に出す文字 */
  setPending(pending: boolean, note = ''): void {
    this._highlight = pending
    this._note.text = pending ? note : ''
    this._paint()
  }

  setEnabled(enabled: boolean): void {
    this._enabled = enabled
    this._minus.setEnabled(enabled)
    this._plus.setEnabled(enabled)
    this._paint()
  }

  private _paint(): void {
    this._valueText.style.fill = this._highlight ? THEME.warn : THEME.text
    this._valueText.alpha = this._enabled ? 1 : 0.55
  }
}

/** 横に並んだ切り替え(タブ) */
export class Tabs extends Container {
  private readonly _bg = new Graphics()
  private readonly _labels: Text[]
  private readonly _tabWidth: number
  private _index = 0
  private _enabled = true

  constructor(labels: string[], tabWidth: number, onChange: (index: number) => void) {
    super()
    this._tabWidth = tabWidth
    this.addChild(this._bg)
    this._labels = labels.map((label, index) => {
      const text = makeLabel(label, 14, THEME.text, true)
      text.anchor.set(0.5)
      text.position.set(index * tabWidth + tabWidth / 2, 18)
      const hit = new Graphics()
        .rect(index * tabWidth, 0, tabWidth, 36)
        .fill({ color: 0, alpha: 0 })
      hit.eventMode = 'static'
      hit.cursor = 'pointer'
      hit.on('pointerdown', () => {
        if (!this._enabled || this._index === index) return
        this.select(index)
        onChange(index)
      })
      this.addChild(hit, text)
      return text
    })
    this.select(0)
  }

  get index(): number {
    return this._index
  }

  setLabel(index: number, label: string): void {
    const text = this._labels[index]
    if (text) text.text = label
  }

  setEnabled(enabled: boolean): void {
    this._enabled = enabled
    this.alpha = enabled ? 1 : 0.55
  }

  select(index: number): void {
    this._index = index
    const width = this._tabWidth * this._labels.length
    this._bg.clear().roundRect(0, 0, width, 36, 18).fill(THEME.cardRaised)
    this._bg.roundRect(index * this._tabWidth + 3, 3, this._tabWidth - 6, 30, 15).fill(THEME.accent)
    this._labels.forEach((label, i) => (label.alpha = i === index ? 1 : 0.6))
  }
}
