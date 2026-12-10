/** 題と、横に並んだ選択肢(オン・オフや段階)。増減つきの値(Stepper)と同じ口で扱う */
import { Container, type Text } from 'pixi.js'
import { Tabs } from './tabs'
import { THEME } from './theme'
import { makeLabel } from './widgets'

export interface ChoiceOptions {
  title: string
  labels: string[]
  /** 選択肢 1 つの幅 */
  tabWidth: number
  value: number
  onChange?: (value: number) => void
}

export class Choice extends Container {
  private readonly _tabs: Tabs
  private readonly _note: Text
  private _value: number

  constructor(options: ChoiceOptions) {
    super()
    this._value = options.value
    const title = makeLabel(options.title, 12, THEME.dim)
    this._tabs = new Tabs(options.labels, options.tabWidth, index => {
      this._value = index
      options.onChange?.(index)
    })
    this._tabs.position.set(0, 22)
    this._tabs.select(options.value)
    this._note = makeLabel('', 11, THEME.warn)
    this._note.position.set(4, 62)
    this.addChild(title, this._tabs, this._note)
  }

  get value(): number {
    return this._value
  }

  /** 値を変える(onChange は呼ばない) */
  setValue(value: number): void {
    this._value = value
    this._tabs.select(value)
  }

  /** まだ送っていない変更として目立たせる。`note` は下に出す文字 */
  setPending(pending: boolean, note = ''): void {
    this._note.text = pending ? note : ''
  }

  setEnabled(enabled: boolean): void {
    this._tabs.setEnabled(enabled)
  }
}
