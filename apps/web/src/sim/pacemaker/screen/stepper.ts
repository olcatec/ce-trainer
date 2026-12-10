/** 題と値と [−][+] の、増減つきの値 */
import { Container, Graphics, type Text } from 'pixi.js'
import { clamp } from '../format'
import { THEME } from './theme'
import { Button, makeLabel } from './widgets'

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
