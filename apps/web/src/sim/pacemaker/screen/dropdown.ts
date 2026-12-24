/**
 * キャンバスの中のドロップダウン。押すと下に選択肢を重ねて開き、選ぶか外を押すと閉じる。
 * 開いた選択肢は、いちばん上の Container(stage)に重ねる(ほかの絵の下に隠れないように)
 */
import { Container, Graphics } from 'pixi.js'
import { THEME } from './theme'
import { Button, makeCard } from './widgets'

export interface DropdownOption<T> {
  value: T
  label: string
}

export interface DropdownOptions<T> {
  width: number
  height: number
  options: readonly DropdownOption<T>[]
  value: T
  onChange: (value: T) => void
  fontSize?: number
  /** 開いた選択肢の幅(既定はボタンと同じ) */
  listWidth?: number
  /** 選択肢の下に、線で分けて置くボタン(ペーパースピードの「縮尺を合わせる」) */
  footer?: { label: string; onSelect: () => void }
}

const _ITEM = 36
const _GAP = 4
const _PAD = 6

/** いちばん上の Container(stage) */
function _root(node: Container): Container {
  return node.parent ? _root(node.parent) : node
}

export class Dropdown<T> extends Container {
  private readonly _button: Button
  private readonly _options: DropdownOptions<T>
  private _value: T
  private _popup: Container | null = null

  constructor(options: DropdownOptions<T>) {
    super()
    this._options = options
    this._value = options.value
    this._button = new Button({
      width: options.width,
      height: options.height,
      text: '',
      fontSize: options.fontSize ?? 15,
      onRelease: () => (this._popup ? this.close() : this._open())
    })
    this.addChild(this._button)
    this._render()
  }

  get value(): T {
    return this._value
  }

  /** 外で変えた値をボタンに映す(onChange は呼ばない) */
  setValue(value: T): void {
    this._value = value
    this._render()
  }

  private _render(): void {
    const option = this._options.options.find(item => item.value === this._value)
    this._button.setText(`${option?.label ?? '—'}  ▾`)
  }

  private _open(): void {
    const root = _root(this)
    const at = root.toLocal(this.toGlobal({ x: 0, y: 0 }))
    // ボタンが縮めた入れ物の中にあれば(ペースメーカクイック判定の絵)、一覧も同じ倍率で出す
    const scale = root.toLocal(this.toGlobal({ x: 1, y: 0 })).x - at.x || 1
    const width = this._options.listWidth ?? this._options.width
    const items = this._options.options
    const popup = new Container()
    // 外を押したら閉じる(透明の地を広く敷く)
    const backdrop = new Graphics()
      .rect(-5000, -5000, 10000, 10000)
      .fill({ color: 0, alpha: 0.001 })
    backdrop.eventMode = 'static'
    backdrop.on('pointerdown', () => this.close())
    const footer = this._options.footer
    const listHeight = items.length * _ITEM + (items.length - 1) * _GAP
    const height = _PAD * 2 + listHeight + (footer ? _GAP * 3 + _ITEM : 0)
    const card = makeCard(width, height, THEME.cardRaised)
    card.scale.set(scale)
    card.position.set(at.x, at.y + (this._options.height + 4) * scale)
    card.eventMode = 'static'
    popup.addChild(backdrop, card)
    items.forEach((item, index) => {
      const button = new Button({
        width: width - _PAD * 2,
        height: _ITEM,
        text: item.label,
        fontSize: this._options.fontSize ?? 15,
        onRelease: () => {
          this.close()
          if (item.value === this._value) return
          this._value = item.value
          this._render()
          this._options.onChange(item.value)
        }
      })
      button.setActive(item.value === this._value)
      button.position.set(_PAD, _PAD + index * (_ITEM + _GAP))
      card.addChild(button)
    })
    if (footer) {
      const y = _PAD + listHeight + _GAP * 1.5
      const line = new Graphics()
        .moveTo(_PAD, y)
        .lineTo(width - _PAD, y)
        .stroke({ width: 1, color: THEME.border })
      const button = new Button({
        width: width - _PAD * 2,
        height: _ITEM,
        text: footer.label,
        fontSize: Math.min(13, this._options.fontSize ?? 15),
        onRelease: () => {
          this.close()
          footer.onSelect()
        }
      })
      button.position.set(_PAD, y + _GAP * 1.5)
      card.addChild(line, button)
    }
    root.addChild(popup)
    this._popup = popup
  }

  close(): void {
    const popup = this._popup
    if (!popup) return
    this._popup = null
    // 押した出来事を配っている途中なので、隠してから後で片付ける
    popup.visible = false
    setTimeout(() => popup.destroy({ children: true }), 0)
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    this.close()
    super.destroy(options)
  }
}
