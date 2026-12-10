/** インテロゲートの前の画面。押すと読み込みの帯が進み、終わると呼び出し元へ知らせる */
import { Container, Graphics } from 'pixi.js'
import type { Translate } from './actions'
import { LAYOUT, SCREEN, THEME } from './theme'
import { Button, makeCard, makeLabel } from './widgets'

/** インテロゲートにかかる時間(実時間) */
const _READ_MS = 1600
const _BAR = 300

export class InterrogateGate extends Container {
  private readonly _bar = new Graphics()
  private readonly _button: Button
  private readonly _t: Translate
  private readonly _width = SCREEN.width - LAYOUT.pad * 2
  private _started: number | null = null

  constructor(t: Translate, onPress: () => void) {
    super()
    this._t = t
    const center = this._width / 2
    const title = makeLabel(t('機器の設定と記録を読み込みます'), 20, THEME.text, true)
    title.anchor.set(0.5, 0)
    title.position.set(center, 72)
    const note = makeLabel(t('読み込むまで、心内心電図とマーカーは出ません。'), 14, THEME.dim)
    note.anchor.set(0.5, 0)
    note.position.set(center, 108)
    this._button = new Button({
      width: 300,
      height: 64,
      text: t('インテロゲート'),
      variant: 'primary',
      fontSize: 22,
      onRelease: onPress
    })
    this._button.position.set(center - 150, 160)
    this.addChild(makeCard(this._width, LAYOUT.cards.height), title, note, this._button, this._bar)
  }

  start(): void {
    this._started = performance.now()
    this._button.setEnabled(false)
    this._button.setText(this._t('読み込み中…'))
  }

  /** 読み込みの帯を進める。終わったら true */
  advance(): boolean {
    if (this._started === null) return false
    const done = Math.min(1, (performance.now() - this._started) / _READ_MS)
    const x = this._width / 2 - _BAR / 2
    this._bar.clear().roundRect(x, 246, _BAR, 8, 4).fill(THEME.cardRaised)
    this._bar.roundRect(x, 246, Math.max(8, _BAR * done), 8, 4).fill(THEME.accentText)
    return done >= 1
  }
}
