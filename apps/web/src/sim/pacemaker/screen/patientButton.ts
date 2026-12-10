/**
 * 上の帯の「患者」のボタン。押すと患者のダイアログ(顔と、安静・歩行・速歩)を開く。
 * 実機のプログラマに活動の切り替えは無いので、患者に声をかける形にした(2026-12-11 オーナー指示)
 */
import { Container, Graphics, type Text } from 'pixi.js'
import type { Translate } from './actions'
import { THEME } from './theme'
import { Button, makeLabel } from './widgets'

const _WIDTH = 168
const _HEIGHT = 36

export const ACTIVITY_LABELS = ['安静', '歩行', '速歩'] as const

/** 人の形(頭と肩)のアイコン */
function _personIcon(color: number): Graphics {
  return new Graphics().circle(0, -5, 6).fill(color).roundRect(-10, 3, 20, 10, 6).fill(color)
}

export class PatientButton extends Container {
  private readonly _label: Text
  private readonly _t: Translate

  constructor(t: Translate, onOpen: () => void) {
    super()
    this._t = t
    const button = new Button({ width: _WIDTH, height: _HEIGHT, text: '', onRelease: onOpen })
    const icon = _personIcon(THEME.accentText)
    icon.position.set(22, _HEIGHT / 2)
    this._label = makeLabel('', 14, THEME.text, true)
    this._label.anchor.set(0, 0.5)
    this._label.position.set(40, _HEIGHT / 2)
    // アイコンと文字は押しても反応させない(下のボタンが受ける)
    icon.eventMode = 'none'
    this._label.eventMode = 'none'
    this.addChild(button, icon, this._label)
  }

  setActivity(level: number): void {
    const name = ACTIVITY_LABELS[level] ?? ACTIVITY_LABELS[0]
    this._label.text = this._t('患者: {activity}', { activity: this._t(name) })
  }
}
