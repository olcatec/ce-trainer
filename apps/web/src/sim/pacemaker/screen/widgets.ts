/** キャンバスの中の部品(文字・カード・ボタン)。増減つきの値は stepper.ts、切り替えは tabs.ts */
import { Container, Graphics, Text } from 'pixi.js'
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

export type ButtonVariant = 'default' | 'primary' | 'danger' | 'warning'

const _FILL: Record<ButtonVariant, readonly [number, number]> = {
  default: [THEME.button, THEME.buttonDown],
  primary: [THEME.accent, THEME.accentDown],
  danger: [THEME.danger, THEME.dangerDown],
  /** 橙の地(人工呼吸器の消音。2026-12-15 オーナー指示) */
  warning: [0xea580c, 0xc2410c]
}

export interface ButtonOptions {
  width: number
  height: number
  text: string
  variant?: ButtonVariant
  fontSize?: number
  /** 字の左に置くアイコン(左上を 0,0 にした絵。字と一緒に横の真ん中に並べる) */
  icon?: Container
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
    if (options.icon) this.addChild(options.icon)
    this._layoutContent()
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
    // 橙の地では、目立たせる枠を白にする(橙の枠が地に溶けるため)
    if (this._active) {
      this._bg.stroke({ width: 3, color: variant === 'warning' ? 0xffffff : THEME.warn })
    } else if (!variant || variant === 'default') this._bg.stroke({ width: 1, color: THEME.border })
    this._text.alpha = this._enabled ? 1 : 0.4
  }

  setEnabled(enabled: boolean): void {
    if (this._enabled === enabled) return
    if (!enabled && this._down) this._setDown(false)
    this._enabled = enabled
    this.cursor = enabled ? 'pointer' : 'default'
    this._draw()
  }

  /**
   * 押したままを解く(離したときと同じく onRelease を呼ぶ)。ページを送るなどで指の追いかけが切れ、
   * Pixi に離した出来事が来ないとき(pointercancel)に使う
   */
  release(): void {
    this._setDown(false)
  }

  /** 目立たせる(テスト中など) */
  setActive(active: boolean): void {
    if (this._active === active) return
    this._active = active
    this._draw()
  }

  setText(text: string): void {
    if (this._text.text === text) return
    this._text.text = text
    this._layoutContent()
  }

  /** アイコンがあれば、アイコンと字を並べて横の真ん中に置く(収まらなければ字を縮める) */
  private _layoutContent(): void {
    const icon = this._options.icon
    if (!icon) return
    const { width, height } = this._options
    const gap = 6
    const iconWidth = icon.width
    this._text.scale.set(1)
    const room = width - 12 - iconWidth - gap
    if (this._text.width > room && room > 0) this._text.scale.set(room / this._text.width)
    const total = iconWidth + gap + this._text.width
    const left = (width - total) / 2
    icon.position.set(left, (height - icon.height) / 2)
    this._text.anchor.set(0, 0.5)
    this._text.position.set(left + iconWidth + gap, height / 2)
  }
}
