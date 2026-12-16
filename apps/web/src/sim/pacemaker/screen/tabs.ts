/** 横に並んだ切り替え */
import { Container, Graphics, type Text } from 'pixi.js'
import { THEME } from './theme'
import { makeLabel } from './widgets'

/** 横に並んだ切り替え(タブ)。`select(-1)` で、どれも選んでいない状態にできる */
export class Tabs extends Container {
  private readonly _bg = new Graphics()
  private readonly _labels: Text[]
  private readonly _tabWidth: number
  private readonly _height: number
  private _index = 0
  private _enabled = true
  private readonly _border: boolean

  /** options: 高さ(既定 36)・字の大きさ(既定 14)・外枠(既定なし)。人工呼吸器の画面は大きめに枠つきで使う */
  constructor(
    labels: string[],
    tabWidth: number,
    onChange: (index: number) => void,
    options: { height?: number; fontSize?: number; border?: boolean } = {}
  ) {
    super()
    this._tabWidth = tabWidth
    const height = options.height ?? 36
    this._height = height
    this._border = options.border ?? false
    this.addChild(this._bg)
    this._labels = labels.map((label, index) => {
      const text = makeLabel(label, options.fontSize ?? 14, THEME.text, true)
      text.anchor.set(0.5)
      text.position.set(index * tabWidth + tabWidth / 2, height / 2)
      const hit = new Graphics()
        .rect(index * tabWidth, 0, tabWidth, height)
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
    const h = this._height
    this._bg
      .clear()
      .roundRect(0, 0, width, h, h / 2)
      .fill(THEME.cardRaised)
    // 外枠は頼まれたときだけ(ペースメーカーの画面は前と同じ枠なし)
    if (this._border) this._bg.stroke({ width: 1, color: THEME.border })
    if (index >= 0) {
      this._bg
        .roundRect(index * this._tabWidth + 3, 3, this._tabWidth - 6, h - 6, (h - 6) / 2)
        .fill(THEME.accent)
    }
    this._labels.forEach((label, i) => (label.alpha = i === index || index < 0 ? 1 : 0.6))
  }
}
