/** 恒久の設定の画面の左の分類の一覧。分類ごとに、いまの値の要約と、まだ送っていない変更の数を出す */
import { Container, Graphics, type Text } from 'pixi.js'
import { modeLabel, type Settings } from '../types'
import type { Translate } from './actions'
import type { Category } from './fieldKit'
import { THEME } from './theme'
import { makeCard, makeLabel } from './widgets'

const _ITEM = 78
const _GAP = 6

/** 並べ方。縦画面(バーチャルペースメーカプログラマ)は 1 列で幅いっぱいにする */
export interface NavLayout {
  columns: number
  itemHeight: number
}

/** 横画面で、分類が高さに収まる項目の高さ(収まれば 78。PMT の対策が入ると 7 つになる) */
export function fitItemHeight(count: number, height: number): number {
  return Math.min(_ITEM, Math.floor((height - 16 - (count - 1) * _GAP) / Math.max(1, count)))
}

/** 分類の一覧の高さ */
export function navHeight(count: number, layout: NavLayout): number {
  const rows = Math.ceil(count / layout.columns)
  return 16 + rows * layout.itemHeight + (rows - 1) * _GAP
}

interface Item {
  category: Category
  bg: Graphics
  summary: Text
  badge: Text
}

export class ParamsNav extends Container {
  private readonly _items: Item[]
  private readonly _itemWidth: number
  private readonly _itemHeight: number
  private _selected: Category

  constructor(
    width: number,
    height: number,
    entries: [Category, string][],
    onSelect: (category: Category) => void,
    layout: NavLayout = { columns: 1, itemHeight: _ITEM }
  ) {
    super()
    const { columns, itemHeight } = layout
    this._itemWidth = (width - 16 - (columns - 1) * _GAP) / columns
    this._itemHeight = itemHeight
    const compact = itemHeight < _ITEM
    this._selected = entries[0]?.[0] ?? 'mode'
    this.addChild(makeCard(width, height))
    this._items = entries.map(([category, title], index) => {
      const item = new Container()
      const column = index % columns
      const row = Math.floor(index / columns)
      item.position.set(8 + column * (this._itemWidth + _GAP), 8 + row * (itemHeight + _GAP))
      const bg = new Graphics()
      const name = makeLabel(title, 15, THEME.text, true)
      name.position.set(14, compact ? 10 : 14)
      const summary = makeLabel('', 12, THEME.dim)
      summary.position.set(14, compact ? 34 : 42)
      const badge = makeLabel('', 12, THEME.warn, true)
      badge.anchor.set(1, 0)
      badge.position.set(this._itemWidth - 14, compact ? 11 : 15)
      item.addChild(bg, name, summary, badge)
      item.eventMode = 'static'
      item.cursor = 'pointer'
      // 離したときに選ぶ(縦画面では、なぞってページを送るときに選ばないように)
      item.on('pointertap', () => {
        this.select(category)
        onSelect(category)
      })
      this.addChild(item)
      return { category, bg, summary, badge }
    })
    this.select(this._selected)
  }

  select(category: Category): void {
    this._selected = category
    for (const item of this._items) {
      const active = item.category === category
      item.bg
        .clear()
        .roundRect(0, 0, this._itemWidth, this._itemHeight, 12)
        .fill(active ? THEME.cardRaised : THEME.card)
        .stroke({ width: active ? 2 : 1, color: active ? THEME.accentText : THEME.border })
    }
  }

  /** 分類ごとの要約と、まだ送っていない変更の数 */
  setStatus(category: Category, summary: string, pending: number): void {
    const item = this._items.find(entry => entry.category === category)
    if (!item) return
    item.summary.text = summary
    item.badge.text = pending > 0 ? `● ${pending}` : ''
  }
}

/** 分類の一覧に出す、いまの値の要約 */
export function categorySummary(
  category: Category,
  s: Settings,
  hasALead: boolean,
  t: Translate
): string {
  const onOff = (value: boolean) => (value ? t('オン') : t('オフ'))
  const volts = (cv: number) => `${(cv / 100).toFixed(2)} V`
  switch (category) {
    case 'mode':
      return hasALead
        ? `${modeLabel(s.mode, s.rate_response)}  ${s.lower_rate_bpm}–${s.upper_rate_bpm} /分`
        : `${modeLabel(s.mode, s.rate_response)}  ${s.lower_rate_bpm} /分`
    case 'output':
      return hasALead
        ? `A ${volts(s.a_amplitude_cv)} ・ V ${volts(s.v_amplitude_cv)}`
        : `V ${volts(s.v_amplitude_cv)}`
    case 'timing':
      return hasALead ? `AV ${s.av_delay_ms} ・ PV ${s.pv_delay_ms} ms` : `VRP ${s.vrp_ms} ms`
    case 'rate':
      return s.rate_response ? `${onOff(true)} ・ ${s.max_sensor_rate_bpm} /分` : onOff(false)
    case 'switch':
      return s.mode_switch ? `${onOff(true)} ・ ${s.ams_detect_rate_bpm} /分` : onOff(false)
    case 'pmt':
      return `PVC ${onOff(s.pvc_response)} ・ PMT ${onOff(s.pmt_intervention)}`
    case 'vpmin':
      return s.vp_min === 'av_search'
        ? t('AV 延長サーチ ・ {value} ms', { value: s.av_search_extended_ms })
        : s.vp_min === 'atrial_priority'
          ? t('心房優先')
          : onOff(false)
  }
}

/** 分類の名前(一覧の上から順に) */
export function categoryTitles(t: Translate, hasALead: boolean): [Category, string][] {
  return [
    ['mode', t('モードとレート')],
    ['output', t('出力と感度')],
    ['timing', hasALead ? t('AV ディレイと不応期') : t('不応期')],
    ['rate', t('レート応答')],
    ['switch', t('モードスイッチ')],
    ['vpmin', t('心室ペーシング抑制')],
    ['pmt', t('PMT の対策')]
  ]
}
