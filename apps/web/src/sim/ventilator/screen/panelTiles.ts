/**
 * 操作パネルの設定値の列(いまのモードの設定値を 1 辺に並べる。モードを変えると項目が入れ替わる。複数社に共通の作法)。
 * 押すと選ぶ(選んでいる間は色が変わる)。未確定の値は別の色、いまは効かない値は薄く出す
 */
import { Container, Graphics, Rectangle, type Text } from 'pixi.js'
import type { Translate } from '@/i18n'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import { displayUnit, fieldLabel, formatField } from './fields'
import { tileGrid, type Box } from './layout'
import type { PanelItem } from './panelModel'
import { VENT_THEME } from './ventTheme'

interface _Tile {
  field: string
  root: Container
  bg: Graphics
  label: Text
  value: Text
  width: number
  height: number
}

const _GAP = 6

/** 字がタイルの幅に収まらないときだけ縮める(PC のまとめたパネルはタイルが細く、名前や単位が切れていた) */
function _fitWidth(text: Text, maxWidth: number): void {
  text.scale.set(1)
  const width = text.width
  if (width > maxWidth && width > 0) text.scale.set(maxWidth / width)
}

export class PanelTiles extends Container {
  private _tiles: _Tile[] = []
  private _signature = ''

  constructor(
    private readonly _box: Box,
    private readonly _maxColumns: number,
    /** 欄の高さの上限(指で押す的の大きさ。layout.ts の MIN_TOUCH) */
    private readonly _maxHeight: number,
    private readonly _font: { label: number; value: number },
    private readonly _t: Translate,
    private readonly _onSelect: (field: string) => void
  ) {
    super()
  }

  /** 項目を描く(項目の並びが変わったときだけ作り直す) */
  update(items: PanelItem[], selected: string | null, nppvType: string): void {
    const signature = items.map(item => item.spec.field).join(',')
    if (signature !== this._signature) this._rebuild(items)
    this._signature = signature
    items.forEach((item, i) => this._paint(this._tiles[i]!, item, selected, nppvType))
  }

  private _rebuild(items: PanelItem[]): void {
    this.removeChildren().forEach(child => child.destroy({ children: true }))
    const { columns, rows } = tileGrid(items.length, this._maxColumns)
    const width = (this._box.width - _GAP * (columns - 1)) / columns
    const height = Math.min(this._maxHeight, (this._box.height - _GAP * (rows - 1)) / rows)
    this._tiles = items.map((item, i) => {
      const root = new Container()
      root.position.set(
        this._box.x + (i % columns) * (width + _GAP),
        this._box.y + Math.floor(i / columns) * (height + _GAP)
      )
      root.eventMode = 'static'
      root.cursor = 'pointer'
      root.hitArea = new Rectangle(0, 0, width, height)
      const field = item.spec.field
      root.on('pointertap', () => this._onSelect(field))
      const bg = new Graphics()
      const label = makeLabel('', this._font.label, VENT_THEME.dim, true)
      label.position.set(8, 4)
      const value = makeLabel('', this._font.value, VENT_THEME.text, true)
      value.position.set(8, height - 6)
      value.anchor.set(0, 1)
      root.addChild(bg, label, value)
      this.addChild(root)
      return { field, root, bg, label, value, width, height }
    })
  }

  private _paint(tile: _Tile, item: PanelItem, selected: string | null, nppvType: string): void {
    const isSelected = tile.field === selected
    const fill = isSelected ? 0x0f3b3a : VENT_THEME.cardRaised
    const border = isSelected
      ? VENT_THEME.selected
      : item.pending
        ? VENT_THEME.pending
        : VENT_THEME.border
    tile.bg
      .clear()
      .roundRect(0, 0, tile.width, tile.height, 8)
      .fill(fill)
      .stroke({ width: isSelected || item.pending ? 3 : 1, color: border })
    const label = fieldLabel(tile.field, this._t, nppvType)
    if (tile.label.text !== label) {
      tile.label.text = label
      _fitWidth(tile.label, tile.width - 16)
    }
    const unit = displayUnit(item.spec).unit
    const value = item.value === undefined ? '--' : formatField(item.spec, item.value, this._t)
    const text = unit && item.value !== undefined ? `${value} ${unit}` : value
    if (tile.value.text !== text) {
      tile.value.text = text
      _fitWidth(tile.value, tile.width - 16)
    }
    tile.value.style.fill = item.pending ? VENT_THEME.pending : VENT_THEME.text
    tile.root.alpha = item.inactive ? 0.45 : 1
  }
}
