/**
 * 操作パネルの「アラーム」の区画: 項目ごとに 1 行(左に名前と単位、両端に下限と上限の欄、間にバー)。
 * バーには、上下限の間(鳴らない範囲)の帯・上下限の印・いまの実測の値の印と数を出す(中身は alarmBars.ts)。
 * - 上限・下限の欄を押すと選ぶ → 調整の区画(panelAdjust.ts)で調整 → 確定(設定と同じ流れ。PanelModel)。
 *   欄の見た目は設定値の列(panelTiles.ts)と同じ: 選んでいる間は青緑、未確定の値は橙
 * - 未確定の値はバーの上でも橙の印で出し、確定した値の場所に細い印を残す
 * - 下限の 0 は「切」: 欄に「切」、バーには下限の印を出さず、帯を左端までつなげる
 * - 実測の値が上下限の外なら、外の側の帯と値の札をアラームの色(優先度の高は赤・中は黄)で塗り、行の枠も同じ色にする
 */
import { Container, Graphics, Rectangle, type Text } from 'pixi.js'
import type { Translate } from '@/i18n'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import { alarmBars, barRatio, isOff, type AlarmBar, type LimitBound } from './alarmBars'
import { formatField } from './fields'
import type { Box, ScreenLayout } from './layout'
import type { PanelItem } from './panelModel'
import { alarmColors, VENT_THEME } from './ventTheme'
import type { View } from '../types'

interface _Chip {
  bound: LimitBound
  root: Container
  bg: Graphics
  label: Text
  value: Text
  /** 上限・下限が無い種類で出す字(押せない) */
  none: Text
  /** いま出している項目(無ければ null) */
  field: string | null
}

interface _Row {
  key: string
  root: Container
  frame: Graphics
  name: Text
  unit: Text
  bar: Graphics
  min: Text
  max: Text
  off: Text
  tag: Container
  tagBg: Graphics
  tagText: Text
  chips: Record<LimitBound, _Chip>
}

interface _Geometry {
  width: number
  height: number
  nameWidth: number
  chipWidth: number
  barLeft: number
  barRight: number
  trackY: number
}

const _GAP = 8
const _TRACK = 14

function _set(text: Text, next: string): void {
  if (text.text !== next) text.text = next
}

/** 字が幅に収まらないときだけ縮める */
function _fitWidth(text: Text, maxWidth: number): void {
  text.scale.set(1)
  const width = text.width
  if (width > maxWidth && width > 0) text.scale.set(maxWidth / width)
}

/** 値を画面の単位で書く(0 を「切」にしない。バーの端の目盛りと実測の値) */
function _plain(item: PanelItem, value: number, t: Translate): string {
  const spec = item.spec
  if (spec.kind !== 'number') return String(value)
  return formatField({ ...spec, zero_off: false }, value, t)
}

export class AlarmBarsView extends Container {
  private _rows: _Row[] = []
  private _signature = ''
  private _geometry: _Geometry | null = null

  constructor(
    private readonly _box: Box,
    private readonly _columns: number,
    private readonly _kind: ScreenLayout,
    private readonly _font: { label: number; value: number; small: number },
    private readonly _t: Translate,
    private readonly _onSelect: (field: string) => void
  ) {
    super()
  }

  /** 描く(項目の並びが変わったときだけ作り直す。実測の値はフレームごとに変わる) */
  update(items: PanelItem[], view: View | null, selected: string | null): void {
    const bars = alarmBars(items, view)
    const signature = bars.map(bar => bar.key).join(',')
    if (signature !== this._signature) this._rebuild(bars)
    this._signature = signature
    bars.forEach((bar, i) => this._paint(this._rows[i]!, bar, selected))
  }

  private _rebuild(bars: AlarmBar[]): void {
    this.removeChildren().forEach(child => child.destroy({ children: true }))
    const columns = this._columns
    const rows = Math.max(1, Math.ceil(bars.length / columns))
    const width = (this._box.width - _GAP * 2 * (columns - 1)) / columns
    const height = (this._box.height - 6 * (rows - 1)) / rows
    const wide = this._kind === 'wide'
    const nameWidth = wide ? 112 : 124
    const chipWidth = wide ? 96 : 120
    const pad = 14
    const g: _Geometry = {
      width,
      height,
      nameWidth,
      chipWidth,
      barLeft: nameWidth + _GAP + chipWidth + _GAP + pad,
      barRight: width - chipWidth - _GAP - pad,
      trackY: Math.round(height * 0.5)
    }
    this._geometry = g
    this._rows = bars.map((bar, i) => {
      const root = new Container()
      root.position.set(
        this._box.x + (i % columns) * (width + _GAP * 2),
        this._box.y + Math.floor(i / columns) * (height + 6)
      )
      const frame = new Graphics()
      const name = makeLabel('', this._font.label, VENT_THEME.text, true)
      name.position.set(10, 8)
      const unit = makeLabel(bar.unit, this._font.small, VENT_THEME.faint)
      unit.position.set(10, 8 + this._font.label + 6)
      const barGraphics = new Graphics()
      const min = makeLabel('', this._font.small - 1, VENT_THEME.faint)
      min.anchor.set(0, 0)
      min.position.set(g.barLeft, g.trackY + _TRACK + 6)
      const max = makeLabel('', this._font.small - 1, VENT_THEME.faint)
      max.anchor.set(1, 0)
      max.position.set(g.barRight, g.trackY + _TRACK + 6)
      const off = makeLabel(this._t('切'), this._font.small - 1, VENT_THEME.dim, true)
      off.anchor.set(0, 1)
      off.position.set(g.barLeft, g.trackY - 4)
      const tag = new Container()
      const tagBg = new Graphics()
      const tagText = makeLabel('', this._font.label + 2, VENT_THEME.text, true)
      tagText.anchor.set(0.5, 0.5)
      tag.addChild(tagBg, tagText)
      const chips = {
        low: this._chip('low', nameWidth + _GAP, chipWidth, height),
        high: this._chip('high', width - chipWidth, chipWidth, height)
      }
      root.addChild(
        frame,
        name,
        unit,
        barGraphics,
        min,
        max,
        off,
        tag,
        chips.low.root,
        chips.high.root
      )
      this.addChild(root)
      return {
        key: bar.key,
        root,
        frame,
        name,
        unit,
        bar: barGraphics,
        min,
        max,
        off,
        tag,
        tagBg,
        tagText,
        chips
      }
    })
  }

  /** 上限・下限の欄(押すと選ぶ。押す的は欄の全体で、行の高さ = 44 CSS px 以上) */
  private _chip(bound: LimitBound, x: number, width: number, height: number): _Chip {
    const root = new Container()
    root.position.set(x, 0)
    root.hitArea = new Rectangle(0, 0, width, height)
    const bg = new Graphics()
    const label = makeLabel(
      this._t(bound === 'high' ? '上限' : '下限'),
      this._font.small,
      VENT_THEME.dim,
      true
    )
    label.position.set(8, 6)
    const value = makeLabel('', this._font.value - 6, VENT_THEME.text, true)
    value.anchor.set(0, 1)
    value.position.set(8, height - 8)
    const none = makeLabel(
      this._t(bound === 'high' ? '上限なし' : '下限なし'),
      this._font.small - 1,
      VENT_THEME.faint
    )
    none.anchor.set(0.5)
    none.position.set(width / 2, height / 2)
    root.addChild(bg, label, value, none)
    const chip: _Chip = { bound, root, bg, label, value, none, field: null }
    root.on('pointertap', () => {
      if (chip.field) this._onSelect(chip.field)
    })
    return chip
  }

  private _paint(row: _Row, bar: AlarmBar, selected: string | null): void {
    const g = this._geometry!
    const alarm = bar.outside ? alarmColors(bar.priority) : null
    row.frame
      .clear()
      .roundRect(0, 0, g.width, g.height, 8)
      .fill(VENT_THEME.screen)
      .stroke({ width: alarm ? 3 : 1, color: alarm ? alarm.fill : VENT_THEME.border })
    const name = bar.label ? this._t(bar.label) : bar.key
    if (row.name.text !== name) {
      row.name.text = name
      _fitWidth(row.name, g.nameWidth - 14)
    }
    for (const bound of ['low', 'high'] as const) {
      this._paintChip(row.chips[bound], bar[bound], selected, g)
    }
    this._paintBar(row, bar, selected, g)
  }

  private _paintChip(
    chip: _Chip,
    item: PanelItem | null,
    selected: string | null,
    g: _Geometry
  ): void {
    const present = item !== null
    chip.label.visible = present
    chip.value.visible = present
    chip.none.visible = !present
    chip.root.eventMode = present ? 'static' : 'none'
    chip.root.cursor = present ? 'pointer' : 'default'
    if (!item) {
      chip.field = null
      chip.bg
        .clear()
        .roundRect(0, 0, g.chipWidth, g.height, 8)
        .stroke({ width: 1, color: VENT_THEME.border, alpha: 0.5 })
      return
    }
    const field = item.spec.field
    chip.field = field
    const isSelected = field === selected
    const border = isSelected
      ? VENT_THEME.selected
      : item.pending
        ? VENT_THEME.pending
        : VENT_THEME.border
    chip.bg
      .clear()
      .roundRect(0, 0, g.chipWidth, g.height, 8)
      .fill(isSelected ? 0x0f3b3a : VENT_THEME.cardRaised)
      .stroke({ width: isSelected || item.pending ? 3 : 1, color: border })
    const text = item.value === undefined ? '--' : formatField(item.spec, item.value, this._t)
    if (chip.value.text !== text) {
      chip.value.text = text
      _fitWidth(chip.value, g.chipWidth - 16)
    }
    chip.value.style.fill = item.pending
      ? VENT_THEME.pending
      : isOff(item)
        ? VENT_THEME.dim
        : VENT_THEME.text
  }

  private _x(bar: AlarmBar, value: number, g: _Geometry): number {
    return g.barLeft + barRatio(bar, value) * (g.barRight - g.barLeft)
  }

  private _paintBar(row: _Row, bar: AlarmBar, selected: string | null, g: _Geometry): void {
    const b = row.bar.clear()
    const y = g.trackY
    const left = g.barLeft
    const right = g.barRight
    const sample = bar.high ?? bar.low!
    _set(row.min, _plain(sample, bar.domain.min, this._t))
    _set(row.max, _plain(sample, bar.domain.max, this._t))
    b.roundRect(left, y, right - left, _TRACK, _TRACK / 2).fill(VENT_THEME.cardRaised)
    const lowValue = typeof bar.low?.value === 'number' ? bar.low.value : null
    const highValue = typeof bar.high?.value === 'number' ? bar.high.value : null
    const lowOff = bar.low === null || isOff(bar.low)
    const bandLeft = lowOff || lowValue === null ? left : this._x(bar, lowValue, g)
    const bandRight = highValue === null ? right : this._x(bar, highValue, g)
    // 鳴らない範囲の帯
    if (bandRight > bandLeft) {
      b.rect(bandLeft, y, bandRight - bandLeft, _TRACK).fill({
        color: VENT_THEME.selected,
        alpha: 0.35
      })
    }
    // 実測の値が外れた側の帯をアラームの色に
    const alarm = bar.outside ? alarmColors(bar.priority) : null
    if (alarm && bar.outside === 'high') {
      b.rect(bandRight, y, right - bandRight, _TRACK).fill({ color: alarm.fill, alpha: 0.85 })
    } else if (alarm && bar.outside === 'low') {
      b.rect(left, y, bandLeft - left, _TRACK).fill({ color: alarm.fill, alpha: 0.85 })
    }
    row.off.visible = bar.low !== null && isOff(bar.low)
    // 上下限の印(未確定は橙。確定した値の場所に細い印を残す)
    for (const item of [bar.low, bar.high]) {
      if (!item || typeof item.value !== 'number' || isOff(item)) continue
      if (
        item.pending &&
        typeof item.confirmed === 'number' &&
        !(item.spec.kind === 'number' && item.spec.zero_off && item.confirmed === 0)
      ) {
        const cx = this._x(bar, item.confirmed, g)
        b.rect(cx - 1, y - 6, 2, _TRACK + 12).fill({ color: VENT_THEME.text, alpha: 0.45 })
      }
      const x = this._x(bar, item.value, g)
      const color =
        item.spec.field === selected
          ? VENT_THEME.selected
          : item.pending
            ? VENT_THEME.pending
            : VENT_THEME.text
      b.roundRect(x - 3, y - 8, 6, _TRACK + 16, 3).fill(color)
    }
    // いまの実測の値: バーの上の三角と札
    const tag = row.tag
    const showValue = bar.current !== null && !bar.hidden
    const text = bar.hidden
      ? '***'
      : bar.current === null
        ? '--'
        : _plain(sample, bar.current, this._t)
    _set(row.tagText, `${this._t('今')} ${text}`)
    const tw = row.tagText.width + 16
    const th = row.tagText.height + 6
    const cx = showValue ? this._x(bar, bar.current!, g) : (left + right) / 2
    const pointerColor = alarm ? alarm.fill : VENT_THEME.text
    if (showValue) {
      b.poly([cx - 8, y - 14, cx + 8, y - 14, cx, y - 2]).fill(pointerColor)
    }
    const tagX = Math.min(right - tw / 2, Math.max(left + tw / 2, cx))
    const tagY = y - 16 - th / 2
    tag.position.set(tagX, tagY)
    row.tagBg.clear().roundRect(-tw / 2, -th / 2, tw, th, 6)
    if (alarm) row.tagBg.fill(alarm.fill)
    else row.tagBg.fill(VENT_THEME.screen).stroke({ width: 1, color: VENT_THEME.border })
    row.tagText.style.fill = alarm ? alarm.text : showValue ? VENT_THEME.text : VENT_THEME.faint
    // 「切」の字は札と重なるときは出さない
    if (row.off.visible && tagX - tw / 2 < left + row.off.width + 4) row.off.visible = false
  }
}
