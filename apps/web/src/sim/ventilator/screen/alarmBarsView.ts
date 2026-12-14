/**
 * 操作パネルの「アラーム」の区画: 項目ごとに縦のバーを 1 本、横に並べる(2026-12-15 オーナー指示で横 → 縦)。
 * 上が上限・下が下限で、上限の欄・バー・下限の欄を縦に積む(スマホ)か、左にバー・右に上限と下限の欄を積む(PC。区画が低いため)。
 * バーには、上下限の間(鳴らない範囲)の帯・上下限の印・いまの実測の値の三角を出す(中身は alarmBars.ts)。
 * 実測の値は三角だけで、数は出さない(数は呼吸器の画面とモニタにある。2026-12-14 オーナー指示)。
 * - 上限・下限の欄を押すと選ぶ → 調整の区画(panelAdjust.ts)で調整 → 確定(設定と同じ流れ。PanelModel)。
 *   欄の見た目は設定値の列(panelTiles.ts)と同じ: 選んでいる間は青緑、未確定の値は橙
 * - 未確定の値はバーの上でも橙の印で出し、確定した値の場所に細い印を残す
 * - 下限の 0 は「切」: 欄に「切」、バーには下限の印を出さず、帯を下端までつなげる
 * - **アラームが鳴っている間**(コアの alarm_status)は、越えた側のバーと、その閾値(バーの印と上限・下限の欄)と列の枠を
 *   優先度の色(高は赤・中は黄)にする(2026-12-15 オーナー指示)。鳴る前の外れ(1 回換気量は 3 呼吸続けてから鳴る)は三角の色だけ
 */
import { Container, Graphics, Rectangle, type Text } from 'pixi.js'
import type { Translate } from '@/i18n'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import { alarmBars, barRatio, isOff, type AlarmBar, type LimitBound } from './alarmBars'
import { formatField } from './fields'
import { MIN_TOUCH, type Box, type ScreenLayout } from './layout'
import type { PanelItem } from './panelModel'
import { alarmColors, VENT_THEME } from './ventTheme'
import type { View } from '../types'

interface _Rect {
  x: number
  y: number
  width: number
  height: number
}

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

interface _Column {
  key: string
  root: Container
  frame: Graphics
  name: Text
  unit: Text
  bar: Graphics
  min: Text
  max: Text
  off: Text
  chips: Record<LimitBound, _Chip>
}

interface _Geometry {
  width: number
  height: number
  /** 名前の幅(字が収まらないときに縮める幅) */
  nameWidth: number
  chips: Record<LimitBound, _Rect>
  /** バーの中心の x と、上端(上限の側)・下端(下限の側)の y */
  barX: number
  barTop: number
  barBottom: number
}

const _GAP = 8
const _TRACK = 16

function _set(text: Text, next: string): void {
  if (text.text !== next) text.text = next
}

/** 字が幅に収まらないときだけ縮める */
function _fitWidth(text: Text, maxWidth: number): void {
  text.scale.set(1)
  const width = text.width
  if (width > maxWidth && width > 0) text.scale.set(maxWidth / width)
}

/** 値を画面の単位で書く(0 を「切」にしない。バーの端の目盛り) */
function _plain(item: PanelItem, value: number, t: Translate): string {
  const spec = item.spec
  if (spec.kind !== 'number') return String(value)
  return formatField({ ...spec, zero_off: false }, value, t)
}

export class AlarmBarsView extends Container {
  private _columns: _Column[] = []
  private _signature = ''
  private _geometry: _Geometry | null = null

  constructor(
    private readonly _box: Box,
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
    bars.forEach((bar, i) => this._paint(this._columns[i]!, bar, selected))
  }

  /** 1 列の中の置き場所。スマホは縦に積み、PC は左にバー・右に欄を積む */
  private _layout(width: number, height: number): _Geometry {
    const touch = MIN_TOUCH[this._kind]
    const label = this._font.label
    const small = this._font.small
    if (this._kind === 'wide') {
      const nameHeight = label + 14
      const chipWidth = Math.round(width * 0.52)
      const chipHeight = Math.max(touch, Math.floor((height - nameHeight - _GAP - 6) / 2))
      const chipX = width - chipWidth - 6
      return {
        width,
        height,
        nameWidth: width - 20,
        chips: {
          high: { x: chipX, y: nameHeight, width: chipWidth, height: chipHeight },
          low: { x: chipX, y: height - chipHeight - 6, width: chipWidth, height: chipHeight }
        },
        barX: Math.round(width * 0.2),
        barTop: nameHeight + 12,
        barBottom: height - 18
      }
    }
    const nameHeight = label + small + 18
    const chipHeight = touch
    const inner = width - 12
    return {
      width,
      height,
      nameWidth: width - 14,
      chips: {
        high: { x: 6, y: nameHeight, width: inner, height: chipHeight },
        low: { x: 6, y: height - chipHeight - 6, width: inner, height: chipHeight }
      },
      barX: Math.round(width * 0.4),
      barTop: nameHeight + chipHeight + 22,
      barBottom: height - chipHeight - 22
    }
  }

  private _rebuild(bars: AlarmBar[]): void {
    this.removeChildren().forEach(child => child.destroy({ children: true }))
    const count = Math.max(1, bars.length)
    const width = (this._box.width - _GAP * (count - 1)) / count
    const height = this._box.height
    const g = this._layout(width, height)
    this._geometry = g
    const wide = this._kind === 'wide'
    this._columns = bars.map((bar, i) => {
      const root = new Container()
      root.position.set(this._box.x + i * (width + _GAP), this._box.y)
      const frame = new Graphics()
      const name = makeLabel('', this._font.label, VENT_THEME.text, true)
      name.position.set(10, 8)
      const unit = makeLabel(bar.unit, this._font.small, VENT_THEME.faint)
      // PC は名前の右に単位(区画が低い)。スマホは名前の下
      unit.position.set(10, 8 + this._font.label + 4)
      unit.visible = !wide
      const barGraphics = new Graphics()
      const scaleX = g.barX + _TRACK / 2 + 6
      const max = makeLabel('', this._font.small - 2, VENT_THEME.faint)
      max.anchor.set(0, 0.5)
      max.position.set(scaleX, g.barTop)
      const min = makeLabel('', this._font.small - 2, VENT_THEME.faint)
      min.anchor.set(0, 0.5)
      min.position.set(scaleX, g.barBottom)
      const off = makeLabel(this._t('切'), this._font.small - 1, VENT_THEME.dim, true)
      off.anchor.set(0, 1)
      off.position.set(scaleX, g.barBottom - 12)
      const chips = {
        high: this._chip('high', g.chips.high),
        low: this._chip('low', g.chips.low)
      }
      root.addChild(frame, name, unit, barGraphics, max, min, off, chips.high.root, chips.low.root)
      this.addChild(root)
      return { key: bar.key, root, frame, name, unit, bar: barGraphics, min, max, off, chips }
    })
  }

  /** 上限・下限の欄(押すと選ぶ。押す的は欄の全体で、高さは layout.ts の MIN_TOUCH 以上) */
  private _chip(bound: LimitBound, rect: _Rect): _Chip {
    const root = new Container()
    root.position.set(rect.x, rect.y)
    root.hitArea = new Rectangle(0, 0, rect.width, rect.height)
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
    value.position.set(8, rect.height - 6)
    const none = makeLabel(
      this._t(bound === 'high' ? '上限なし' : '下限なし'),
      this._font.small - 1,
      VENT_THEME.faint
    )
    none.anchor.set(0.5)
    none.position.set(rect.width / 2, rect.height / 2)
    _fitWidth(none, rect.width - 8)
    root.addChild(bg, label, value, none)
    const chip: _Chip = { bound, root, bg, label, value, none, field: null }
    root.on('pointertap', () => {
      if (chip.field) this._onSelect(chip.field)
    })
    return chip
  }

  private _paint(column: _Column, bar: AlarmBar, selected: string | null): void {
    const g = this._geometry!
    const sounding = bar.sounding ? alarmColors(bar.priority) : null
    column.frame
      .clear()
      .roundRect(0, 0, g.width, g.height, 8)
      .fill(VENT_THEME.screen)
      .stroke({ width: sounding ? 3 : 1, color: sounding ? sounding.fill : VENT_THEME.border })
    const name = bar.label ? this._t(bar.label) : bar.key
    const title = this._kind === 'wide' ? `${name} ${bar.unit}` : name
    if (column.name.text !== title) {
      column.name.text = title
      _fitWidth(column.name, g.nameWidth)
    }
    for (const bound of ['high', 'low'] as const) {
      const color = bar.sounding === bound ? sounding : null
      this._paintChip(column.chips[bound], bar[bound], selected, g.chips[bound], color)
    }
    this._paintBar(column, bar, selected, g)
  }

  private _paintChip(
    chip: _Chip,
    item: PanelItem | null,
    selected: string | null,
    rect: _Rect,
    alarm: { fill: number; text: number } | null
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
        .roundRect(0, 0, rect.width, rect.height, 8)
        .stroke({ width: 1, color: VENT_THEME.border, alpha: 0.5 })
      return
    }
    const field = item.spec.field
    chip.field = field
    const isSelected = field === selected
    // 選んでいる・未確定の印を優先し、そうでなければ鳴っている閾値をアラームの色で塗る
    const border = isSelected
      ? VENT_THEME.selected
      : item.pending
        ? VENT_THEME.pending
        : alarm
          ? alarm.fill
          : VENT_THEME.border
    const fill = isSelected ? 0x0f3b3a : alarm && !item.pending ? alarm.fill : VENT_THEME.cardRaised
    chip.bg
      .clear()
      .roundRect(0, 0, rect.width, rect.height, 8)
      .fill(fill)
      .stroke({ width: isSelected || item.pending || alarm ? 3 : 1, color: border })
    const text = item.value === undefined ? '--' : formatField(item.spec, item.value, this._t)
    if (chip.value.text !== text) {
      chip.value.text = text
      _fitWidth(chip.value, rect.width - 16)
    }
    const onAlarm = alarm !== null && !isSelected && !item.pending
    chip.label.style.fill = onAlarm ? alarm.text : VENT_THEME.dim
    chip.value.style.fill = item.pending
      ? VENT_THEME.pending
      : onAlarm
        ? alarm.text
        : isOff(item)
          ? VENT_THEME.dim
          : VENT_THEME.text
  }

  /** 値の y(上が上限の側) */
  private _y(bar: AlarmBar, value: number, g: _Geometry): number {
    return g.barBottom - barRatio(bar, value) * (g.barBottom - g.barTop)
  }

  private _paintBar(column: _Column, bar: AlarmBar, selected: string | null, g: _Geometry): void {
    const b = column.bar.clear()
    const left = g.barX - _TRACK / 2
    const top = g.barTop
    const bottom = g.barBottom
    const sample = bar.high ?? bar.low!
    _set(column.min, _plain(sample, bar.domain.min, this._t))
    _set(column.max, _plain(sample, bar.domain.max, this._t))
    b.roundRect(left, top, _TRACK, bottom - top, _TRACK / 2).fill(VENT_THEME.cardRaised)
    const lowValue = typeof bar.low?.value === 'number' ? bar.low.value : null
    const highValue = typeof bar.high?.value === 'number' ? bar.high.value : null
    const lowOff = bar.low === null || isOff(bar.low)
    const bandBottom = lowOff || lowValue === null ? bottom : this._y(bar, lowValue, g)
    const bandTop = highValue === null ? top : this._y(bar, highValue, g)
    // 鳴らない範囲の帯
    if (bandBottom > bandTop) {
      b.rect(left, bandTop, _TRACK, bandBottom - bandTop).fill({
        color: VENT_THEME.selected,
        alpha: 0.35
      })
    }
    // 鳴っている間は、越えた側のバーをアラームの色に
    const sounding = bar.sounding ? alarmColors(bar.priority) : null
    if (sounding && bar.sounding === 'high' && bandTop > top) {
      b.rect(left, top, _TRACK, bandTop - top).fill({ color: sounding.fill, alpha: 0.9 })
    } else if (sounding && bar.sounding === 'low' && bottom > bandBottom) {
      b.rect(left, bandBottom, _TRACK, bottom - bandBottom).fill({
        color: sounding.fill,
        alpha: 0.9
      })
    }
    column.off.visible = bar.low !== null && isOff(bar.low)
    // 上下限の印(未確定は橙。確定した値の場所に細い印を残す。鳴っている閾値はアラームの色)
    for (const bound of ['low', 'high'] as const) {
      const item = bar[bound]
      if (!item || typeof item.value !== 'number' || isOff(item)) continue
      if (
        item.pending &&
        typeof item.confirmed === 'number' &&
        !(item.spec.kind === 'number' && item.spec.zero_off && item.confirmed === 0)
      ) {
        const cy = this._y(bar, item.confirmed, g)
        b.rect(left - 6, cy - 1, _TRACK + 12, 2).fill({ color: VENT_THEME.text, alpha: 0.45 })
      }
      const y = this._y(bar, item.value, g)
      const color =
        item.spec.field === selected
          ? VENT_THEME.selected
          : item.pending
            ? VENT_THEME.pending
            : sounding && bar.sounding === bound
              ? sounding.fill
              : VENT_THEME.text
      b.roundRect(left - 8, y - 3, _TRACK + 16, 6, 3).fill(color)
    }
    // いまの実測の値: バーの左の、バーを指す三角(隠している間・値が無い間は出さない)
    if (bar.current !== null && !bar.hidden) {
      const cy = this._y(bar, bar.current, g)
      const alarm = bar.outside ? alarmColors(bar.priority) : null
      const tip = left - 2
      b.poly([tip - 18, cy - 10, tip - 18, cy + 10, tip, cy]).fill(
        alarm ? alarm.fill : VENT_THEME.text
      )
    }
  }
}
