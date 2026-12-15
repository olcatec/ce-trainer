/**
 * 設定値の数字と単位を分けて描く(数字は大きく太く、単位は小さく薄く。2026-12-15 オーナー指示)。
 * 数字の右に単位を並べ、下の線をそろえる。幅に収まらないときは両方を同じ割合で縮める
 */
import { Container, type Text } from 'pixi.js'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import { VENT_THEME } from './ventTheme'

/** 単位の字の大きさ(数字の大きさに対して) */
const _UNIT_RATIO = 0.5
const _GAP = 5

export class ValueUnit extends Container {
  readonly value: Text
  readonly unit: Text
  private _maxWidth = Infinity

  constructor(valueSize: number) {
    super()
    this.value = makeLabel('', valueSize, VENT_THEME.text, true)
    this.unit = makeLabel('', Math.max(13, Math.round(valueSize * _UNIT_RATIO)), VENT_THEME.faint)
    this.value.anchor.set(0, 1)
    this.unit.anchor.set(0, 1)
    this.addChild(this.value, this.unit)
  }

  /** 右へ広がってよい幅(超えたら縮める) */
  setMaxWidth(width: number): void {
    this._maxWidth = width
    this._fit()
  }

  set(value: string, unit: string): void {
    if (this.value.text === value && this.unit.text === unit) return
    this.value.text = value
    this.unit.text = unit
    this._fit()
  }

  setColor(color: number): void {
    this.value.style.fill = color
  }

  private _fit(): void {
    this.scale.set(1)
    const unitShown = this.unit.text !== ''
    this.unit.visible = unitShown
    // 数字の字の下の余白と単位の下の余白をそろえる(下端を数字の少し上に)
    const descent = Math.round(this.value.height * 0.12)
    this.unit.position.set(this.value.width + _GAP, -descent + Math.round(this.unit.height * 0.12))
    const width = this.value.width + (unitShown ? _GAP + this.unit.width : 0)
    if (width > this._maxWidth && width > 0) this.scale.set(this._maxWidth / width)
  }
}
