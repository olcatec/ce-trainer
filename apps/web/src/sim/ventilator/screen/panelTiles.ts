/**
 * 操作パネルの設定値(いまのモードの設定値を並べる。モードを変えると項目が入れ替わる。複数社に共通の作法)。
 * 項目はグループ(主な設定・吸気の時間と形・トリガーと終了・無呼吸とマスク)ごとに枠と見出しを付け、主な設定は大きいタイルにする
 * (settingsGroups.ts。2026-12-15 オーナー指示)。押すと選ぶ(選んでいる間は色が変わる)。未確定の値は別の色、いまは効かない値は薄く出す
 */
import { Container, Graphics, Rectangle, type Text } from 'pixi.js'
import type { Translate } from '@/i18n'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import { displayUnit, fieldLabel, formatField } from './fields'
import type { Box } from './layout'
import type { PanelItem } from './panelModel'
import { groupSettings, layoutSettings, SETTING_GROUP_LABEL } from './settingsGroups'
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
    /** 小さい欄の高さの上限(指で押す的の大きさ。layout.ts の MIN_TOUCH。大きい欄はその 1.4 倍まで) */
    private readonly _maxHeight: number,
    private readonly _font: { label: number; value: number; header: number },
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
    const groups = groupSettings(
      items.map((item, index) => ({ item, index })),
      entry => entry.item.spec.field
    )
    const wide = this._maxColumns > 6
    const layout = layoutSettings(groups, this._box, {
      mainColumns: wide ? 7 : 3,
      smallColumns: this._maxColumns,
      smallHeight: this._maxHeight,
      header: this._font.header + 8
    })
    // グループの枠と見出し
    for (const rect of layout.groups) {
      const frame = new Graphics()
        .roundRect(rect.x, rect.y, rect.width, rect.height, 10)
        .fill({ color: VENT_THEME.screen, alpha: 0.6 })
        .stroke({ width: 1, color: VENT_THEME.border })
      const header = makeLabel(
        this._t(SETTING_GROUP_LABEL[rect.id]),
        this._font.header,
        VENT_THEME.faint,
        true
      )
      header.position.set(rect.x + 10, rect.y + 4)
      _fitWidth(header, rect.width - 20)
      this.addChild(frame, header)
    }
    this._tiles = layout.tiles.map(rect => {
      const item = items[rect.index]!
      const { width, height } = rect
      const root = new Container()
      root.position.set(rect.x, rect.y)
      root.eventMode = 'static'
      root.cursor = 'pointer'
      root.hitArea = new Rectangle(0, 0, width, height)
      const field = item.spec.field
      root.on('pointertap', () => this._onSelect(field))
      const bg = new Graphics()
      const label = makeLabel('', this._font.label, VENT_THEME.dim, true)
      label.position.set(8, 4)
      // 主な設定は値の字を大きく(区画が低いときは高さに合わせて縮める)
      const valueSize = rect.large
        ? Math.min(this._font.value + 10, Math.max(this._font.value, Math.round(height * 0.42)))
        : this._font.value
      const value = makeLabel('', valueSize, VENT_THEME.text, true)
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
